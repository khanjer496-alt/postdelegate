import { AgentToolInterface } from '@gitroom/nestjs-libraries/chat/agent.tool.interface';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { Injectable, HttpException } from '@nestjs/common';
import { PostsService } from '@gitroom/nestjs-libraries/database/prisma/posts/posts.service';
import { checkAuth } from '@gitroom/nestjs-libraries/chat/auth.context';

@Injectable()
export class DeletePostTool implements AgentToolInterface {
  constructor(private _postsService: PostsService) {}
  name = 'deletePostTool';
  optionalOnSelfHosted = true;

  run() {
    return createTool({
      id: 'deletePostTool',
      mcp: {
        annotations: {
          title: 'Delete Post',
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      description: `
Deletes one existing post (scheduled, draft, published or errored) on one channel, together with its comments. A post created for several channels has a separate id on each channel. A repeating post is listed once per repetition with the same id, and deleting it deletes every repetition.
A deleted scheduled post is not published. Deleting a published post removes it from PostDelegate only; it stays live on the social network. Deletion cannot be undone.
Input: id, a post id as returned by postsListTool.
Returns the deleted postId, or output.errors with the reason the post cannot be deleted.
`,
      inputSchema: z.object({
        id: z.string().describe('The id of the post, as returned by postsListTool'),
      }),
      outputSchema: z.object({
        output: z
          .object({
            postId: z.string(),
          })
          .or(z.object({ errors: z.string() })),
      }),
      execute: async (inputData, context) => {
        checkAuth(inputData, context);
        const organizationId = JSON.parse(
          (context?.requestContext as any)?.get('organization') as string
        ).id;

        const [post] = await this._postsService.getPostsRecursively(
          inputData.id,
          false,
          organizationId,
          true
        );

        if (!post) {
          return { output: { errors: 'Post not found' } };
        }

        // deleting goes by group, which a comment shares with its whole thread
        if (post.parentPostId) {
          return {
            output: {
              errors:
                'This id belongs to a comment, pass the id of the main post',
            },
          };
        }

        try { await this._postsService.deletePost(organizationId, post.group); }
        catch (error) { if (error instanceof HttpException) return { output: { errors: error.message } }; throw error; }

        return { output: { postId: post.id } };
      },
    });
  }
}
