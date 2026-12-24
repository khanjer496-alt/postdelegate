import { Injectable } from '@nestjs/common';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { AgentToolInterface } from '../agent.tool.interface';
import { checkAuth } from '../auth.context';
import { PostsService } from '../../database/prisma/posts/posts.service';

@Injectable()
export class PostUnscheduleTool implements AgentToolInterface {
  constructor(private readonly posts: PostsService) {}
  name = 'postUnscheduleTool';
  optionalOnSelfHosted = true;
  run() {
    return createTool({
      id: this.name,
      description: `
Cancels the scheduled publication of a post created through MCP. The post and its comments go back to draft, keeping their content and publication-attempt history. A post that was approved or waiting for review, or any post when the workspace requires approval for agent posts, goes back to review. Unless it went back to review, postResumeTool can queue it again. Nothing is deleted on the social network, and segments already published stay published.
Input: postId, the id of the main post.
Returns { status, postId, publishedSegmentIds } with status UNSCHEDULED, PARTIALLY_UNSCHEDULED or ALREADY_PUBLISHED. A post created before publication tracking existed, a post with a publish attempt still in progress, or a post whose state changed during the call returns BLOCKED or OUTCOME_UNKNOWN with a reason, and is not cancelled.
An agent credential needs the Publisher role; any other connection with write access can call it.
`,
      mcp: {
        annotations: {
          title: 'Unschedule Post',
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
      inputSchema: z.object({
        postId: z.string().describe('The id of the main post, from postsListTool'),
      }),
      outputSchema: z.object({ output: z.any() }),
      execute: async (input, context) => {
        checkAuth(input, context);
        const org = JSON.parse(
          (context?.requestContext as any)?.get('organization')
        ).id;
        return { output: await this.posts.unscheduleMcp(org, input.postId) };
      },
    });
  }
}

@Injectable()
export class PostResumeTool implements AgentToolInterface {
  constructor(private readonly posts: PostsService) {}
  name = 'postResumeTool';
  optionalOnSelfHosted = true;
  run() {
    return createTool({
      id: this.name,
      description: `
Resumes publishing a tracked MCP post whose publication stopped or was cancelled by postUnscheduleTool. Only the segments (post and comments) not confirmed as published are sent to the social network; confirmed segments are never sent again. The workspace's current approval and channel rules apply.
Input: postId, the id of the main post.
Returns { status, reason?, warnings?, completionLabel? }: RESUMED when publishing restarted, ALREADY_PUBLISHED when every segment is confirmed (with any follow-up warnings), ALREADY_ACTIVE when publishing is already running, BLOCKED when the post needs human approval, predates publication tracking or saving is temporarily unavailable, and OUTCOME_UNKNOWN when the outcome of an earlier attempt or the state of the current publishing run cannot be confirmed, in which case no retry is made. Not every network can confirm an earlier attempt's outcome.
completionLabel, when present, summarizes the outcome: "Sent to TikTok inbox" means the creator can finish the post in TikTok.
An agent credential needs the Publisher role; any other connection with write access can call it.
`,
      mcp: {
        annotations: {
          title: 'Resume Confirmed Unpublished Segments',
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
          openWorldHint: true,
        },
      },
      inputSchema: z.object({
        postId: z.string().describe('The id of the main post, from postsListTool'),
      }),
      outputSchema: z.object({ output: z.any() }),
      execute: async (input, context) => {
        checkAuth(input, context);
        const org = JSON.parse(
          (context?.requestContext as any)?.get('organization')
        ).id;
        return { output: await this.posts.resumeMcp(org, input.postId) };
      },
    });
  }
}
