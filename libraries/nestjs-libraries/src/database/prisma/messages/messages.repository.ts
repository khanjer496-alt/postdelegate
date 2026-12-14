import { Injectable } from '@nestjs/common';
import { PrismaRepository } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';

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

// A failed status that arrived before its send was stored leaves an own row
// without text; it shows once the send fills it in (saveSent)
const SHOWN = { NOT: { own: true, text: '' } };

// the statuses a message may still move on from, so a late `sent` or
// `delivered` never replaces `read` or `failed`
const EARLIER_STATUSES: Record<string, string[]> = {
  sent: ['sent'],
  delivered: ['sent', 'delivered'],
};

// The stored conversations of the Messages inbox (PD_FF_MESSAGES) for
// channels whose platform delivers messages by webhook (WhatsApp). Every
// query is scoped to one organization's channel.
@Injectable()
export class MessagesRepository {
  constructor(private _message: PrismaRepository<'directMessage'>) {}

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
      orderBy: { sentAt: 'desc' },
      select: STORED_MESSAGE,
    });
  }

  // the newest messages of one conversation, newest first
  thread(orgId: string, integrationId: string, conversationId: string, limit: number) {
    return this._message.model.directMessage.findMany({
      where: { organizationId: orgId, integrationId, conversationId, ...SHOWN },
      orderBy: { sentAt: 'desc' },
      take: limit,
      select: STORED_MESSAGE,
    });
  }

  // a message delivered twice (webhooks are retried) is stored once
  saveMessages(
    rows: {
      organizationId: string;
      integrationId: string;
      conversationId: string;
      participantName: string;
      platformMessageId: string;
      own: boolean;
      text: string;
      status?: string;
      sentAt: Date;
    }[]
  ) {
    return this._message.model.directMessage.createMany({
      data: rows,
      skipDuplicates: true,
    });
  }

  // A message the channel sent from the inbox. A delivery status can arrive
  // before this is stored (a failure right away): the row it left behind
  // gets the text, and keeps its status
  saveSent(row: {
    organizationId: string;
    integrationId: string;
    conversationId: string;
    participantName: string;
    platformMessageId: string;
    text: string;
    sentAt: Date;
  }) {
    return this._message.model.directMessage.upsert({
      where: {
        integrationId_platformMessageId: {
          integrationId: row.integrationId,
          platformMessageId: row.platformMessageId,
        },
      },
      create: { ...row, own: true, status: 'sent' },
      update: { text: row.text, participantName: row.participantName },
    });
  }

  // The delivery status of a message the channel sent; a read never goes back
  // to delivered when Meta sends the two out of order. A failure for a
  // message not stored yet (the send is still being saved) is kept as a row
  // of its own, which the send then completes
  async updateStatus(
    channels: { id: string; organizationId: string }[],
    platformMessageId: string,
    status: string,
    error?: string,
    failed?: { conversationId: string; sentAt: Date }
  ) {
    const integrationIds = channels.map((channel) => channel.id);
    const updated = await this._message.model.directMessage.updateMany({
      where: {
        integrationId: { in: integrationIds },
        platformMessageId,
        own: true,
        ...(EARLIER_STATUSES[status]
          ? {
              OR: [
                { status: null },
                { status: { in: EARLIER_STATUSES[status] } },
              ],
            }
          : {}),
      },
      data: { status, error: error || null },
    });
    if (updated.count || status !== 'failed' || !failed) return updated;
    return this._message.model.directMessage.createMany({
      data: channels.map((channel) => ({
        organizationId: channel.organizationId,
        integrationId: channel.id,
        conversationId: failed.conversationId,
        platformMessageId,
        own: true,
        status,
        error: error || null,
        sentAt: failed.sentAt,
      })),
      skipDuplicates: true,
    });
  }

  // stored messages older than `before`, of every workspace (retention)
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
      where: { id: { in: rows.map((row) => row.id) } },
    });
    return { found: rows.length, count };
  }
}
