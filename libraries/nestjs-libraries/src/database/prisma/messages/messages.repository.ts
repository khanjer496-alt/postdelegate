import { Injectable } from '@nestjs/common';
import { Integration, Prisma } from '@prisma/client';
import { PrismaRepository, PrismaTransaction } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

const STORED_MESSAGE = {
  platformMessageId: true,
  conversationId: true,
  participantName: true,
  own: true,
  text: true,
  status: true,
  error: true,
  sentAt: true,
} as const;

// A delivery status that arrived before its send was stored leaves an own row
// without text; it shows once the send fills it in (saveSent)
const SHOWN = { NOT: { own: true, text: '' } };

// Stronger delivery evidence wins regardless of webhook order. Neither a
// repeated failure nor a delayed send receipt can erase actual delivery.
const EARLIER_STATUSES = new Map<string, string[]>([
  ['sent', []],
  ['failed', ['sent']],
  ['delivered', ['sent', 'failed']],
  ['read', ['sent', 'failed', 'delivered']],
]);

export type MessageOwner = Pick<
  Integration,
  'id' | 'organizationId' | 'providerIdentifier' | 'internalId' |
  'rootInternalId' | 'messagingGeneration' | 'messagingConnectedAt'
>;

type MessageWrite = {
  owner: MessageOwner;
  organizationId: string;
  integrationId: string;
  conversationId: string;
  participantName: string;
  platformMessageId: string;
  text: string;
  sentAt: Date;
};

// The stored conversations of the Messages inbox (PD_FF_MESSAGES) for
// channels whose platform delivers messages by webhook (WhatsApp). Every
// query is scoped to one organization's channel.
@Injectable()
export class MessagesRepository {
  constructor(
    private _message: PrismaRepository<'directMessage'>,
    private _transaction: PrismaTransaction
  ) {}

  // Take the same row lock as disconnect/reconnect. A writer that got the
  // lock first is included in the purge. One that waited no longer matches
  // its old generation. No provider I/O occurs inside the transaction.
  private async claim(tx: Prisma.TransactionClient, owner: MessageOwner) {
    const { id, organizationId, providerIdentifier, internalId, rootInternalId,
      messagingGeneration, messagingConnectedAt } = owner;
    if (!messagingGeneration || !messagingConnectedAt || !rootInternalId) return false;
    const changed = await tx.integration.updateMany({
      where: {
        id, organizationId, providerIdentifier, internalId, rootInternalId,
        messagingGeneration, messagingConnectedAt, deletedAt: null,
        organization: { deletedAt: null },
      },
      data: { messagingGeneration },
    });
    if (!changed.count) return false;
    const other = await tx.integration.findFirst({
      where: { providerIdentifier, internalId, deletedAt: null, id: { not: id } },
      select: { id: true },
    });
    return !other;
  }

  // The newest message of each of the latest conversations, newest first.
  // The database picks the conversations (a grouped read on the
  // integrationId, conversationId, sentAt index), not a scan of every row
  async conversations(orgId: string, integrationId: string, limit: number) {
    const latest = await this._message.model.directMessage.groupBy({
      by: ['conversationId'],
      where: { organizationId: orgId, integrationId, ...SHOWN },
      _max: { sentAt: true },
      orderBy: { _max: { sentAt: 'desc' } },
      take: limit,
    });
    if (!latest.length) return [];
    return this._message.model.directMessage.findMany({
      where: {
        organizationId: orgId,
        integrationId,
        ...SHOWN,
        OR: latest.map((item) => ({
          conversationId: item.conversationId,
          sentAt: item._max.sentAt!,
        })),
      },
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
      select: STORED_MESSAGE,
    });
  }

  // the newest messages of one conversation, newest first
  thread(orgId: string, integrationId: string, conversationId: string, limit: number) {
    return this._message.model.directMessage.findMany({
      where: { organizationId: orgId, integrationId, conversationId, ...SHOWN },
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
      take: limit,
      select: STORED_MESSAGE,
    });
  }

  // The customer-service window depends on the newest inbound message,
  // even when all messages in the current page were sent by the business.
  latestInbound(orgId: string, integrationId: string, conversationId: string) {
    return this._message.model.directMessage.findFirst({
      where: { organizationId: orgId, integrationId, conversationId, own: false },
      orderBy: { sentAt: 'desc' },
      select: { sentAt: true },
    });
  }

  // Acquire each channel once, in a stable order across webhook batches.
  async saveMessages(rows: MessageWrite[]) {
    return this._transaction.model.$transaction(async (tx) => {
      const owners = new Map(rows.map(({ owner }) => [owner.id, owner]));
      let count = 0;
      for (const id of [...owners.keys()].sort()) {
        const owner = owners.get(id)!;
        if (!(await this.claim(tx, owner))) continue;
        const data = rows
          .filter((row) =>
            row.integrationId === id &&
            row.organizationId === owner.organizationId &&
            row.owner.messagingGeneration === owner.messagingGeneration &&
            row.sentAt > owner.messagingConnectedAt!
          )
          .map(({ owner: _owner, ...row }) => ({ ...row, own: false }));
        if (data.length) {
          count += (await tx.directMessage.createMany({ data, skipDuplicates: true })).count;
        }
      }
      return { count };
    });
  }

  // A receipt may have arrived first. Fill in the actual recipient, text
  // and send time without overwriting a later delivery state.
  saveSent({ owner, ...row }: MessageWrite) {
    return this._transaction.model.$transaction(async (tx) => {
      if (row.organizationId !== owner.organizationId || row.integrationId !== owner.id ||
          !(await this.claim(tx, owner))) return false;
      const { conversationId, participantName, text, sentAt } = row;
      await tx.directMessage.upsert({
        where: {
          integrationId_platformMessageId: {
            integrationId: row.integrationId,
            platformMessageId: row.platformMessageId,
          },
          organizationId: row.organizationId,
          own: true,
        },
        create: { ...row, own: true, status: 'sent' },
        update: { conversationId, participantName, text, sentAt },
        select: { id: true },
      });
      return true;
    });
  }

  // A receipt cannot start a conversation. Keep only its platform id and
  // delivery metadata until a matching outbound send supplies the recipient.
  async updateStatus(
    owner: MessageOwner,
    platformMessageId: string,
    status: string,
    sentAt: Date,
    error?: string
  ) {
    const earlier = EARLIER_STATUSES.get(status);
    if (!earlier || !owner.messagingConnectedAt || !(sentAt > owner.messagingConnectedAt)) return;
    return this._transaction.model.$transaction(async (tx) => {
      if (!(await this.claim(tx, owner))) return;
      const where = {
        integrationId: owner.id,
        organizationId: owner.organizationId,
        platformMessageId,
        own: true,
      };
      const delivery = { status, error: status === 'failed' ? error || null : null };
      await tx.directMessage.createMany({
        data: [{ ...where, ...delivery, conversationId: '', sentAt }],
        skipDuplicates: true,
      });
      await tx.directMessage.updateMany({
        where: { ...where, OR: [{ status: null }, { status: { in: earlier } }] },
        data: delivery,
      });
    });
  }

  // whether the channel has a conversation with this id (one shown)
  async hasConversation(orgId: string, integrationId: string, conversationId: string) {
    return !!(await this._message.model.directMessage.findFirst({
      where: { organizationId: orgId, integrationId, conversationId, ...SHOWN },
      select: { id: true },
    }));
  }

  // up to `take` stored messages sent before `before`
  async deleteOlderThan(before: Date, take: number) {
    const rows = await this._message.model.directMessage.findMany({
      where: { sentAt: { lt: before } },
      select: { id: true },
      take,
    });
    if (!rows.length) return { found: 0, count: 0 };
    const { count } = await this._message.model.directMessage.deleteMany({
      where: { id: { in: rows.map((row) => row.id) }, sentAt: { lt: before } },
    });
    return { found: rows.length, count };
  }
}
