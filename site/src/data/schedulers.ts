import { AVAILABLE_NETWORKS } from './networks';
// Channel landing pages. Availability comes from NETWORKS (`available`); `docs` points to our own guide.
// Every fact on an available page comes from its channel guide in src/pages/docs/channels.
// Optional fields (action, description, about, steps, settings, faq, guides) add the search-facing
// sections of the template. Not-live entries leave them out and only get the shared FAQ.
export interface Scheduler {
  slug: string; key: string; name: string; h1: string; intro: string;
  /** Not-live pages only: what the connection waits on, for example "Meta approves PostDelegate". */
  pending?: string;
  /** Optional example in the English sandbox. */
  demo?: { href: string; label: string };
  plan: string[]; limits: string[]; docs: string;
  /** Verb phrase used in the title and headings, for example "Schedule Tumblr Posts". */
  action?: string;
  /** Meta description override, 140-160 characters. */
  description?: string;
  /** English <title> override (65 characters at most) for search intent the default "{name} Scheduler: {action} | PostDelegate" title misses. */
  title?: string;
  /** Paragraphs under "What you can publish". */
  about?: string[];
  /** Numbered steps; they render as the how-to section and its HowTo JSON-LD. */
  steps?: { name: string; text: string }[];
  /** Rows of the post-settings table. */
  settings?: { label: string; note: string }[];
  /** Page-specific questions. Answers are plain text; [label](/path) links are allowed. */
  faq?: { q: string; a: string }[];
  /** Replaces the shared answer to "Can Claude or ChatGPT post to {name}?" where that answer is not true for the network. */
  aiAnswer?: string;
  /** Related guides shown near the end of the page. */
  guides?: { href: string; label: string }[];
  /** How to do it in the network itself, shown before the product sections. Every step comes from the
   * pages listed in `sources`: the network's own help pages, or other coverage where it has none.
   * Translated pages use their locale's version instead. */
  nativeHowTo?: NativeHowTo;
  /** "When PostDelegate fits better" section shown after the native how-to. */
  fitTitle?: string; fitPoints?: string[];
}
export interface NativeHowTo { title: string; intro: string; sections: { heading: string; steps: string[] }[]; sources: { label: string; href: string }[]; sourcesLabel: string }
export const SCHEDULERS: Scheduler[] = [
  {
    slug: "instagram-scheduler", key: "instagram", name: "Instagram",
    action: "Schedule Instagram posts and Reels",
    title: "Instagram Scheduler for Posts and Reels | PostDelegate",
    description: "Schedule Instagram photos, carousels and Reels for Business or Creator accounts. Connect with Instagram Login, no Facebook Page needed. Try free for 7 days.",
    h1: "Schedule Instagram posts and Reels.",
    intro: "Sign in with Instagram to plan photos, carousels and Reels for a Business or Creator account. Pick a time on your calendar and PostDelegate publishes for you.",
    steps: [
      { name: "Connect Instagram", text: "Choose Add Channel and select Instagram (Standalone). Sign in with your professional Instagram account and grant publishing access." },
      { name: "Choose your format", text: "Select Create Post and choose the Instagram channel. For Post / Reel, attach a photo, a single video for a Reel or several items for a carousel." },
      { name: "Review the post", text: "Write the caption, check the order of the attachments and review the preview for this account." },
      { name: "Schedule it", text: "Pick a date and time and choose Add to Calendar. Use Save as draft if the post still needs approval." },
    ],
    plan: [
      "Share a photo with a caption of up to 2,200 characters.",
      "Arrange several photos or videos in a carousel.",
      "Upload a single video as a Reel with the audio already in the file.",
    ],
    limits: [
      "Instagram Login requires a professional account. Personal accounts cannot connect.",
      "Every Instagram post needs an image or video. For a text-only version, choose a channel such as Threads.",
    ],
    docs: "/docs/channels/instagram",
    faq: [
      { q: "Do I need a Facebook Page to schedule Instagram posts?", a: "No. Use Instagram Login with an Instagram Business or Creator account. Connect a [Facebook Page](/docs/channels/facebook) separately if you also want to publish there." },
      { q: "How do I schedule an Instagram Reel?", a: "Choose Post / Reel and attach one video. Include the sound in your upload because Instagram’s audio library is unavailable through this connection. Check the preview, pick a time and choose Add to Calendar." },
    ],
    guides: [
      { href: "/guides/schedule-instagram-posts-with-claude", label: "How to schedule Instagram posts with Claude" },
      { href: "/tools/instagram-image-resizer", label: "Resize an Instagram image or Reel cover" },
      { href: "/tools/instagram-character-counter", label: "Check the length of an Instagram caption" },
      { href: "/threads-scheduler", label: "Schedule posts on Threads" },
    ],
  },
  {
    slug: "linkedin-scheduler", key: "linkedin", name: "LinkedIn",
    action: "Schedule LinkedIn Posts",
    description: "Schedule LinkedIn posts to your personal profile: text, images, a video or an image carousel, on one calendar. 7-day free trial, no card required.",
    h1: "Schedule LinkedIn posts to your personal profile.",
    intro: "Connect your LinkedIn personal profile to PostDelegate and schedule text posts, images, an image carousel or a video alongside the rest of your plan. Company Pages are not available yet: that connection is waiting on LinkedIn's approval.",
    about: [
      "A LinkedIn post can be up to 3,000 characters of text on its own, or carry images or one video. PostDelegate counts the characters as you type and keeps the text, the media and the settings together with the planned post, on the same calendar as your other channels.",
      "Several images can go out as one multi-image post or as a carousel. For a carousel, PostDelegate combines the images into one PDF document and posts that to LinkedIn. You can also add text comments that go out under your post.",
    ],
    steps: [
      { name: "Connect your LinkedIn profile", text: "On the calendar page choose Add Channel, then LinkedIn. Finish the LinkedIn sign-in, then check that the connected profile is the one you want. LinkedIn may use the account already signed in to your browser, so switch accounts on LinkedIn first if you need a different one." },
      { name: "Write the post", text: "Choose Create Post and select the LinkedIn channel. Write up to 3,000 characters. Media is optional: attach images, or one MP4 video." },
      { name: "Choose the LinkedIn settings", text: "To publish the images as a carousel, turn on Post as images carousel and give it a name under Carousel slide name. Leave it off for a standard post." },
      { name: "Pick a time and schedule it", text: "Choose a date and time, then Add to Calendar. Use Save as draft to hold the post back, or Post now to publish it right away." },
    ],
    plan: [
      "Connect your personal profile from Add Channel with LinkedIn sign-in.",
      "Write a text post, or attach images or one video.",
      "Turn several images into a carousel, and use Add comment to add text comments under the post.",
    ],
    settings: [
      { label: "Post as images carousel", note: "Optional. Needs at least two images and no video. The images are combined into one PDF document, sized to the largest image." },
      { label: "Carousel slide name", note: "Optional, shown when the carousel is on. It becomes the title of the document. If you leave it empty, the title is slides." },
    ],
    limits: [
      "PostDelegate posts to personal LinkedIn profiles. Company Pages are waiting on LinkedIn's approval, and connecting your profile does not give access to a Page you manage.",
      "Posts to a personal profile are always public.",
      "Images and video cannot be mixed in one post, and a post takes one video at most.",
      "Comments added under a post can only contain text.",
    ],
    docs: "/docs/channels/linkedin",
    faq: [
      { q: "Can I schedule posts to a LinkedIn Company Page?", a: "Not yet. Company Pages use a separate connection that is waiting on LinkedIn's approval, and we do not promise a date. Connecting your personal profile does not give access to a Page you manage. See [what is waiting on approval](/docs/channels/coming-soon)." },
      { q: "How do I schedule a LinkedIn carousel?", a: "Attach at least two images, turn on Post as images carousel in the LinkedIn settings and give the carousel a name. PostDelegate combines the images into one PDF document and posts it at the time you pick. A carousel cannot include a video." },
      { q: "Can I add a comment to a scheduled LinkedIn post?", a: "Yes. Choose Add comment under the post and write the text. The comment goes out under your post after it is published. Comments can only contain text." },
      { q: "Can I connect more than one LinkedIn profile?", a: "Yes. Each profile is its own channel. Sign out of LinkedIn or switch accounts in your browser first, then choose Add Channel and LinkedIn again." },
    ],
    guides: [
      { href: "/tools/linkedin-character-counter", label: "Check the length of a LinkedIn post" },
      { href: "/tools/linkedin-image-resizer", label: "Resize an image for LinkedIn" },
    ],
  },
  {
    slug: "facebook-scheduler", key: "facebook", name: "Facebook",
    action: "Schedule Facebook Page Posts",
    description: "Schedule posts to the Facebook Pages you manage: text, photos, videos and stories, on one calendar. Pages only. 7-day free trial, no card required.",
    h1: "Schedule Facebook Page posts from one calendar.",
    intro: "Connect the Facebook Pages you manage to PostDelegate with Facebook sign-in and schedule text posts, photos, videos and stories alongside the rest of your plan. PostDelegate posts to Pages, not to personal profiles or groups.",
    about: [
      "A Facebook Page post can be plain text, a set of photos or a video, and a story can carry one or more photos or videos. PostDelegate keeps the text, the media and the settings together with the planned post, on the same calendar as your other channels.",
      "Text posts can carry a link preview or, when they are short, one of Facebook's backgrounds. Video posts can have a title. Each Page you connect is its own channel, so a team can plan several Pages side by side.",
    ],
    steps: [
      { name: "Connect your Facebook Page", text: "On the calendar page choose Add Channel, then Facebook Page. Sign in with Facebook, share the Pages you want to post to, then choose the Page to connect." },
      { name: "Start a post", text: "Choose Create Post and select the Facebook channel. Write the post text and attach photos or a video if you want them." },
      { name: "Fill in the Facebook settings", text: "Choose Post or Story. For a text post you can add an embedded link or a background; for a video post you can add a title. A story needs at least one photo or video." },
      { name: "Pick a time and schedule it", text: "Choose a date and time, then Add to Calendar. Use Save as draft to hold the post back, or Post now to publish it right away." },
    ],
    plan: [
      "Connect from Add Channel, sign in with Facebook and choose the Page.",
      "Keep the text, photos or video with the planned post.",
      "Choose a feed post or a story, and add a link preview, background or video title where it applies.",
    ],
    settings: [
      { label: "Post Type", note: "Post or Story. Each photo or video in a story is published as its own story." },
      { label: "Embedded URL", note: "Optional, for text posts without media. Facebook shows the link as a preview card." },
      { label: "Video Title", note: "Optional, for video posts. Not used on stories." },
      { label: "Background", note: "Optional, for text-only posts shorter than 130 characters. If Facebook no longer offers it, the post goes out as plain text." },
    ],
    limits: [
      "PostDelegate posts to Facebook Pages you manage. Personal profiles and groups are not supported.",
      "A story needs at least one photo or video.",
      "Connect Instagram professional accounts and Threads profiles separately from Facebook Pages.",
    ],
    docs: "/docs/channels/facebook",
    faq: [
      { q: "Can I schedule posts to my personal Facebook profile?", a: "No. PostDelegate publishes to Facebook Pages you manage. Facebook does not let schedulers post to personal profiles, and groups are not supported either." },
      { q: "Can I schedule Facebook stories?", a: "Yes. Set Post Type to Story and attach at least one photo or video. Each photo or video goes out as its own story on the Page." },
      { q: "Can I connect more than one Facebook Page?", a: "Yes. Each Page is its own channel and counts as one channel on your plan. Choose Add Channel and Facebook Page again, then pick the other Page." },
    ],
  },
  {
    slug: "tiktok-scheduler", key: "tiktok", name: "TikTok",
    action: "Schedule TikTok Videos",
    description: "Schedule TikTok videos from one calendar. Send them to your TikTok inbox to publish publicly, or post them as Only me. 7-day free trial, no card required.",
    h1: "Schedule TikTok videos from one calendar.",
    intro: "Connect a TikTok account to PostDelegate and schedule videos alongside the rest of your plan. Until TikTok finishes its Direct Post audit, videos published directly can only be set to Only me, and the TikTok account has to be private. To publish publicly, send the video to your TikTok inbox and post it from the TikTok app.",
    about: [
      "TikTok posts are videos, so the work is in the file, the caption and how the post should go out. PostDelegate keeps those together on the same calendar as your other channels.",
      "You can post directly to TikTok, or upload to the creator inbox and finish the post in the TikTok app within 24 hours. Until TikTok finishes its Direct Post audit, a direct post can only be set to Only me, and the TikTok account has to be private. Inbox upload is the way to finish a public post in TikTok today.",
    ],
    steps: [
      { name: "Connect your TikTok account", text: "On the calendar page choose Add Channel, then TikTok. Sign in with TikTok and approve the permissions." },
      { name: "Start a post and add the video", text: "Choose Create Post and select the TikTok channel. Attach a video. Every TikTok video post needs a video file." },
      { name: "Choose how it should go out", text: "Under Content posting method, pick “Post content directly to TikTok” or “Send to TikTok inbox to add a sound”. Until TikTok finishes its audit, direct posts can only be set to Only me and the TikTok account has to be private. The composer will not schedule another choice. To publish publicly, send the video to your TikTok inbox and post it from the app." },
      { name: "Pick a time and schedule it", text: "Choose a date and time, then Add to Calendar. Use Save as draft to hold the video back, or Post now to send it right away." },
    ],
    plan: [
      "Connect from Add Channel and sign in with TikTok.",
      "Keep the caption and video with the planned post.",
      "Choose a direct post or an inbox upload.",
    ],
    settings: [
      { label: "Content posting method", note: "Required. Post directly to TikTok, or upload to the TikTok inbox and finish the post in the TikTok app within 24 hours." },
      { label: "Who can see this post?", note: "Required for a direct post. Until the Direct Post audit is finished, choose Only me: the composer will not schedule another choice, and the TikTok account has to be private." },
      { label: "Title", note: "Optional, for photo posts, up to 90 characters. For videos, the PostDelegate composer accepts captions up to 2,000 characters." },
    ],
    limits: [
      "Direct posts are limited to Only me on a private TikTok account until TikTok finishes its Direct Post audit.",
      "Inbox uploads expire after 24 hours, and TikTok limits pending inbox posts to five in any 24-hour period.",
      "TikTok Business is not offered on PostDelegate today.",
    ],
    docs: "/docs/channels/tiktok",
    guides: [{ href: "/tools/tiktok-slideshow-maker", label: "Make a TikTok slideshow with a free watermarked preview" }],
    faq: [
      { q: "Can I publish a public TikTok post from PostDelegate today?", a: "Yes, through your TikTok inbox. Until TikTok finishes its Direct Post audit, a post sent straight to TikTok can only be set to Only me, and the TikTok account has to be private. To publish publicly, send the video to your TikTok inbox and finish the post in the TikTok app." },
      { q: "What is an inbox upload?", a: "It sends the video to the creator inbox in the TikTok app. You open TikTok, finish the caption and privacy there, and publish it yourself. Inbox items expire after 24 hours." },
    ],
    aiAnswer: "Yes, to your TikTok inbox, but not straight to your profile. Connect PostDelegate to Claude or ChatGPT over MCP, and the assistant can create a draft or a scheduled TikTok post for you. When it goes out, the video is sent to your TikTok inbox. You open the TikTok app, add the caption, choose who can see it and publish it there within 24 hours. Direct posting is only done in the PostDelegate composer. AI is bring-your-own, and PostDelegate never charges for it. See the [Claude setup](/docs/mcp/claude) and the [ChatGPT setup](/docs/mcp/chatgpt).",
  },
  {
    slug: "threads-scheduler", key: "threads", name: "Threads",
    action: "Schedule posts on Threads",
    title: "Threads Scheduler for Text, Photos and Video | PostDelegate",
    description: "Schedule posts on Threads with text, photos or video. Plan a sequence of replies, review the order and publish from one calendar. Try free for 7 days.",
    h1: "Schedule posts on Threads.",
    intro: "Connect your Threads profile and schedule a single post or a series of replies. Keep the text, media and timing together on your PostDelegate calendar.",
    nativeHowTo: {
      title: "Can you schedule a post in the Threads app itself?",
      intro: "Yes. The Threads app has had its own scheduling since January 2025, so a single post does not need another tool. We found no Meta help page for it as of December 2026, so these steps come from the Threads account’s own announcement and the other pages linked below, and the wording in your app may differ.",
      sections: [
        { heading: "Schedule a post in Threads", steps: [
          "Open Threads and write your post.",
          "Open the three-dot menu in the composer and choose Schedule.",
          "Pick a date and time, then choose Schedule again to confirm.",
          "To edit or delete the post before it goes out, open it in your drafts.",
        ] },
      ],
      sourcesLabel: "Sources, checked December 2026:",
      sources: [
        { label: "Threads: how to schedule a post", href: "https://www.threads.com/@threads/post/DFLXKN5yOQj" },
        { label: "TechCrunch: Threads rolls out a post scheduler", href: "https://techcrunch.com/2025/01/23/threads-rolls-out-a-post-scheduler-markup-feature-and-more/" },
        { label: "MacRumors: Threads now lets you schedule posts", href: "https://www.macrumors.com/2025/01/24/threads-now-lets-you-schedule-posts/" },
        { label: "Sked Social: How to schedule Threads posts in 2026", href: "https://skedsocial.com/blog/schedule-threads-posts" },
      ],
    },
    fitTitle: "When PostDelegate fits better",
    fitPoints: [
      "You want an opening post and a series of replies to go out together. MacRumors reported in January 2025 that Threads could not schedule replies, and as of December 2026 we found nothing from Meta about scheduling a whole chain.",
      "The same update goes to other networks, such as Instagram or Bluesky, from one post, with the text adjusted for each.",
      "Someone else should approve the post before it goes out, including a client who approves from a link without an account.",
    ],
    steps: [
      { name: "Connect your profile", text: "Choose Add Channel, then Threads. Sign in, approve access and check the profile name when you return." },
      { name: "Write the first post", text: "Select Create Post and choose your Threads channel. Write the opening post and add a photo or video if you want one." },
      { name: "Add replies if needed", text: "Choose Add post in a thread for each follow-up. Review the order and check the character count for each entry." },
      { name: "Choose a time", text: "Pick the date and time for the first post and choose Add to Calendar. Save as draft keeps it on your calendar for editing." },
    ],
    plan: [
      "Start a conversation with a text-only post.",
      "Attach a photo or video, or group several items into a carousel.",
      "Turn a longer update into a series of replies to your own post.",
    ],
    limits: [
      "Allow up to 500 characters per entry. Emoji can take up more than one character in the counter.",
      "Connect Threads separately, even if you already use Instagram in PostDelegate.",
    ],
    docs: "/docs/channels/threads",
    faq: [
      { q: "Can I schedule a whole thread?", a: "Yes. Add the opening post and use Add post in a thread for each reply. PostDelegate publishes the replies in order, with each one responding to the previous entry." },
      { q: "Can I schedule a Threads post without an image?", a: "Yes. Select your Threads profile and write the text. You can leave the media section empty." },
      { q: "Can you schedule posts in the Threads app?", a: "Yes. As of December 2026 you can write a post in Threads, open the three-dot menu in the composer, choose Schedule and pick a date and time. PostDelegate is for a series of replies, posts that also go to other networks, and posts that someone should approve first." },
    ],
    guides: [
      { href: "/tools/threads-character-counter", label: "Check the length of a Threads post" },
      { href: "/instagram-scheduler", label: "Schedule Instagram posts and Reels" },
    ],
  },
  {"slug": "pinterest-scheduler", "key": "pinterest", "pending": "Pinterest approves PostDelegate", "name": "Pinterest", "h1": "Pinterest scheduler: waiting on Pinterest’s approval.", "intro": "You cannot connect Pinterest or schedule Pins on PostDelegate yet. While you wait, you can plan posts for the networks that are open today.", "plan": ["Prepare the caption, media and destination link together.", "Review board and post settings when the connection is available.", "Plan Pins alongside the rest of your content."], "limits": ["Board access depends on the connected Pinterest account.", "App access and publishing permissions must be confirmed."], "docs": "/docs/channels/coming-soon"},
  {
    slug: "youtube-scheduler", key: "youtube", name: "YouTube",
    action: "Schedule YouTube Videos",
    description: "Schedule YouTube video uploads with a title, public, private or unlisted visibility, a thumbnail and tags. 7-day free trial, no card required.",
    h1: "Schedule YouTube videos from one calendar.",
    intro: "Connect a YouTube channel to PostDelegate with Google sign-in and schedule video uploads with a title, visibility, thumbnail and tags.",
    about: [
      "A YouTube post is a video, a title and a visibility choice. Unlike a text network, nothing about it can be left until the last minute, so PostDelegate keeps the video file, the title, the description and the thumbnail together with the planned post. Everything is ready before the scheduled time arrives.",
      "The text you write in the composer becomes the video description, up to 5,000 characters. A planned video sits on the same calendar as your other channels, so you can see a launch video next to the posts that announce it.",
    ],
    steps: [
      { name: "Connect your YouTube channel", text: "On the calendar page choose Add Channel, then YouTube. Sign in with Google, approve the permissions and, if your Google account has more than one channel, choose the one to connect." },
      { name: "Start a post and add the video", text: "Choose Create Post and select the YouTube channel. Attach an MP4 video as the post's attachment. Every YouTube post needs a video." },
      { name: "Fill in the YouTube settings", text: "Add a title of 2 to 100 characters and choose Public, Private or Unlisted. Optionally set Made for kids, add a thumbnail and add tags. The post text becomes the description." },
      { name: "Pick a time and schedule it", text: "Choose a date and time, then Add to Calendar. Use Save as draft to hold the video back, or Post now to upload it right away." },
    ],
    plan: ["Connect from Add Channel, sign in with Google and choose the channel.", "Keep the title, description and video with the planned post.", "Set visibility to Public, Private or Unlisted, and add an optional thumbnail and tags."],
    settings: [
      { label: "Title", note: "Required. 2 to 100 characters." },
      { label: "Visibility", note: "Required. Public, Private or Unlisted." },
      { label: "Made for kids", note: "Optional. Yes or No." },
      { label: "Thumbnail", note: "Optional image. Custom thumbnails need a phone-verified YouTube channel, and YouTube may ignore them on videos it treats as Shorts. The video is still published if YouTube rejects a thumbnail." },
      { label: "Tags", note: "Optional. All tags together can use at most 500 characters; a tag with a space counts two extra characters." },
    ],
    limits: ["Signing in to PostDelegate with Google does not by itself connect a YouTube channel.", "Every YouTube post needs a video file. Uploads follow YouTube's own daily quota."],
    docs: "/docs/channels/youtube",
    faq: [
      { q: "Can I schedule a YouTube video as private or unlisted?", a: "Yes. Visibility is a required setting on every YouTube post, and you can choose Public, Private or Unlisted for each video." },
      { q: "Can I add a custom thumbnail to a scheduled YouTube video?", a: "Yes, add an optional thumbnail image to the post. Custom thumbnails need a phone-verified YouTube channel, and YouTube may ignore them on videos it treats as Shorts. If YouTube rejects the thumbnail, the video is still published." },
    ],
    guides: [
      { href: "/guides/schedule-youtube-videos", label: "How to schedule YouTube videos" },
      { href: "/tools/youtube-title-checker", label: "Check a YouTube title and description" },
    ],
  },
  {
    demo: { href: "/demo#bluesky", label: "Try a Bluesky post" },
    slug: "bluesky-scheduler", key: "bluesky", name: "Bluesky",
    action: "Schedule Bluesky Posts",
    description: "Schedule Bluesky posts and threads with images or video from one calendar, connected with an app password. 7-day free trial, no card required.",
    h1: "Schedule Bluesky posts and threads.",
    intro: "Connect a Bluesky account to PostDelegate with an app password and schedule posts and threads alongside the rest of your plan.",
    nativeHowTo: {
      title: "Can you schedule a post in the Bluesky app itself?",
      intro: "No. The Bluesky app has no scheduling of its own as of December 2026. Scheduled posts are still an open feature request on the app's GitHub page. To schedule a post you need a separate tool that connects to your account, such as PostDelegate.",
      sections: [],
      sourcesLabel: "Source, checked December 2026:",
      sources: [
        { label: "Bluesky app on GitHub: Scheduled Posts", href: "https://github.com/bluesky-social/social-app/issues/4810" },
      ],
    },
    about: [
      "Bluesky posts are short, so the work is in timing and in the follow-ups. PostDelegate counts your characters as you type against Bluesky's 300-character limit, lets you attach up to four images or one video, and turns extra entries into a thread of replies.",
      "You connect with an app password instead of your main password. An app password is a separate password you can revoke in Bluesky at any time, so PostDelegate never holds the password you sign in with.",
    ],
    steps: [
      { name: "Create a Bluesky app password", text: "In the Bluesky app open Settings, Privacy and security, App passwords, and create one. Bluesky owns that screen, so its wording may change." },
      { name: "Connect the account", text: "On the calendar page choose Add Channel, then Bluesky. Leave Service as https://bsky.social unless your account lives on another Bluesky-compatible server, enter your handle as the Identifier, paste the app password and click Connect." },
      { name: "Write the post or thread", text: "Choose Create Post and select the Bluesky channel. Write up to 300 characters and attach up to four images or one MP4 video. Use Add post in a thread to add replies." },
      { name: "Schedule it", text: "Pick a date and time and choose Add to Calendar. Use Save as draft to review it first, or Post now to publish immediately." },
    ],
    plan: ["Connect from Add Channel with your handle and a Bluesky app password.", "Prepare the message and up to four images or one video in the composer.", "Add more entries to publish a thread of replies."],
    limits: ["Bluesky posts are limited to 300 characters, and images and video cannot be mixed in one post.", "Two-factor authentication on the Bluesky account is not supported for the connection."],
    docs: "/docs/channels/bluesky",
    faq: [
      { q: "Do I have to give PostDelegate my Bluesky password?", a: "No. You connect with an app password, which you create in Bluesky and can revoke without changing your main password. If two-factor authentication is turned on for the account, the connection does not support it." },
      { q: "Can I schedule a Bluesky thread?", a: "Yes. Add more entries to the post with Add post in a thread, and they are published as a thread of replies. You can also delay a follow-up so it appears after the first post." },
      { q: "Can you schedule posts in the Bluesky app?", a: "No, the Bluesky app has no scheduling of its own as of December 2026. In PostDelegate, connect your account with an app password, write the post, pick a date and time and choose Add to Calendar." },
    ],
    guides: [{ href: "/guides/schedule-bluesky-posts", label: "How to schedule Bluesky posts and threads" }],
  },
  {
    slug: "devto-scheduler", key: "devto", name: "DEV.to",
    action: "Schedule DEV.to Articles",
    description: "Schedule DEV.to articles in Markdown with tags, a cover image, an organization and a canonical URL. 7-day free trial, no credit card required.",
    h1: "Schedule DEV.to articles in Markdown.",
    intro: "Connect a DEV Community account to PostDelegate with an API key and schedule Markdown articles with tags, a cover image and a canonical URL.",
    about: [
      "DEV articles are written in Markdown, and PostDelegate's composer switches to a Markdown editor when you select a DEV channel. You can set the title, up to four tags, a cover image, an optional organization and a canonical URL, then choose when the article goes out.",
      "If the article first appeared on your own blog or another site, the canonical URL setting tells DEV where the original lives. DEV rejects a canonical URL that another DEV article already uses, so the error shows up when you schedule rather than as a surprise later.",
    ],
    steps: [
      { name: "Generate a DEV API key", text: "In your DEV Community account settings, under Extensions, generate an API key. DEV owns that screen, so its wording may change." },
      { name: "Connect the account", text: "On the calendar page choose Add Channel, then Dev.to. Paste the key into API key and save. Your name and avatar appear on the channel when DEV recognises the key." },
      { name: "Write the article", text: "Choose Create Post, select the DEV channel, enter a title of at least two characters and write the body in Markdown." },
      { name: "Add settings and schedule", text: "Add up to four tags, an optional cover image, a canonical URL and an organization. Pick a date and time and choose Add to Calendar." },
    ],
    plan: ["Connect from Add Channel with a DEV API key.", "Write the article title and Markdown body in the composer.", "Add up to four tags, a cover image, a canonical URL or an organization."],
    settings: [
      { label: "Title", note: "Required, at least 2 characters." },
      { label: "Cover image", note: "Optional." },
      { label: "Canonical URL", note: "Optional. Use it when the article first appeared elsewhere. DEV rejects a canonical URL it already has." },
      { label: "Organization", note: "Optional. Publish under one of your DEV organizations." },
      { label: "Tags", note: "Up to 4, picked from DEV's tag list." },
    ],
    limits: ["DEV publishes the article straight away when the post goes out. Keep a draft in PostDelegate to hold it back.", "DEV rejects a canonical URL another article already uses."],
    docs: "/docs/channels/devto",
    faq: [
      { q: "Can I set a canonical URL on a scheduled DEV.to article?", a: "Yes. Canonical URL is an optional setting. Use it when the article first appeared on another site. DEV rejects a canonical URL that another DEV article already uses." },
      { q: "Will DEV keep my article as a draft until I publish it?", a: "No. DEV publishes the article straight away when the PostDelegate post goes out. To hold an article back, keep it as a draft in PostDelegate rather than relying on a draft on DEV." },
    ],
    guides: [{ href: "/guides/cross-post-blog-articles", label: "Cross-post articles with canonical URLs" }],
  },
  {
    slug: "tumblr-scheduler", key: "tumblr", name: "Tumblr",
    action: "Schedule Tumblr Posts",
    description: "Schedule Tumblr posts with text, up to 30 images or a video, plus a title, link and tags. Sign in with Tumblr. 7-day free trial, no card required.",
    h1: "Schedule Tumblr posts to your blog.",
    intro: "Connect a Tumblr blog to PostDelegate by signing in with Tumblr, then schedule posts with text, images or a video.",
    about: [
      "Tumblr is a blogging platform, and a PostDelegate post becomes one post on the blog you connected. It can hold long text, up to 30 images or a single MP4 video, with an optional title, a link, a source credit and tags.",
      "You connect through Tumblr's own sign-in, so PostDelegate never sees your Tumblr password. If your account has several blogs, connect each one as its own channel and pick the right one in the composer.",
    ],
    steps: [
      { name: "Sign in with Tumblr", text: "On the calendar page choose Add Channel, then Tumblr. Sign in with Tumblr and approve the permissions PostDelegate asks for: posting to your blogs and staying signed in." },
      { name: "Choose the blog", text: "Choose the blog to connect. To post to another blog on the same account, add it as a second channel." },
      { name: "Write the post", text: "Choose Create Post and select the Tumblr channel. Write the text, up to 32,768 characters, and add up to 30 images or one MP4 video." },
      { name: "Add settings and schedule", text: "Optionally add a title, link URL, source URL and tags separated by commas. Pick a date and time and choose Add to Calendar." },
    ],
    plan: ["Sign in with Tumblr and choose the blog to connect.", "Write text and add up to 30 images or one MP4 video.", "Add an optional title, link, source credit and tags."],
    settings: [
      { label: "Title", note: "Optional. Shown as a heading at the top of the post." },
      { label: "Link URL", note: "Optional. Added to the post as a link." },
      { label: "Source URL", note: "Optional. Credits where the content came from." },
      { label: "Tags", note: "Optional. Separate tags with commas." },
    ],
    limits: ["Each post is published straight away on the blog, not saved as a draft on Tumblr. Keep a draft in PostDelegate to hold it back.", "Tumblr caps how many posts, uploads and videos a blog can publish each day. A post over the cap fails with Tumblr's reason."],
    docs: "/docs/channels/tumblr",
    faq: [
      { q: "Can I schedule posts to more than one Tumblr blog?", a: "Yes. Each connection is one blog. To post to another blog on the same Tumblr account, add it as a second channel from Add Channel." },
      { q: "What happens if I hit Tumblr's daily limit?", a: "Tumblr caps how many posts, uploads and videos a blog can publish each day. A post that goes over the cap fails with Tumblr's reason shown on the calendar. Schedule it for the next day." },
    ],
  },
  {
    slug: "wordpress-scheduler", key: "wordpress", name: "WordPress",
    action: "Schedule WordPress Blog Posts",
    description: "Schedule WordPress posts and pages with categories, tags and a featured image through your site's REST API. 7-day free trial, no credit card needed.",
    h1: "Schedule WordPress posts from one calendar.",
    intro: "Connect a WordPress site to PostDelegate with an application password and schedule posts or pages with categories, tags and a featured image.",
    about: [
      "PostDelegate talks to your site through the WordPress REST API with an application password, a built-in WordPress feature. Your login password is never used. The post type, status, categories and tags are loaded from your own site, so you choose from what actually exists there.",
      "The composer writes HTML, so the post arrives in WordPress as you formatted it. Put pictures inside the content where they should appear, using images from the media library. A separate main image is uploaded to your WordPress media library and used as the featured image.",
    ],
    steps: [
      { name: "Create an application password", text: "In WordPress open Users, Profile, Application Passwords and create one for a user who is allowed to create posts. Some hosts and security plugins turn application passwords off." },
      { name: "Connect the site", text: "On the calendar page choose Add Channel, then WordPress. Enter the full Domain URL such as https://example.com, the WordPress username and the application password, then save. PostDelegate calls your site's REST API to check the details." },
      { name: "Write the post", text: "Choose Create Post and select the WordPress channel. Enter a title of at least two characters, choose a post type and write the body as HTML, up to 100,000 characters." },
      { name: "Choose status and schedule", text: "Set Status to Publish, Draft, Pending or Private, add categories, tags and a main image, then pick a date and time and choose Add to Calendar." },
    ],
    plan: ["Connect with your site address, username and an application password.", "Write the post as HTML, with categories, tags and a main image.", "Choose the post type and status, such as Publish, Draft, Pending or Private."],
    settings: [
      { label: "Title", note: "Required, at least 2 characters." },
      { label: "Post type", note: "Required. Choose from the types on your site, such as posts and pages." },
      { label: "Status", note: "Publish (the default), Draft, Pending or Private." },
      { label: "Categories", note: "Optional. Loaded from your site." },
      { label: "Tags", note: "Optional. Loaded from your site." },
      { label: "Main image", note: "Optional featured image. It is uploaded to your media library." },
    ],
    limits: ["The site must be reachable from the internet with the REST API turned on, and the user needs a role that can create posts.", "A security plugin or server setting that blocks the REST API or strips the Authorization header makes WordPress reject the login."],
    docs: "/docs/channels/wordpress",
    faq: [
      { q: "Does PostDelegate need a plugin on my WordPress site?", a: "Our guide asks for none. The connection uses your site's REST API and a WordPress application password, which is a built-in feature. Some hosts and security plugins turn application passwords or the REST API off, and then the connection fails with a message saying what to allow." },
      { q: "Can I save a scheduled post as a draft in WordPress?", a: "Yes. Status can be Publish, Draft, Pending or Private, and Publish is the default. Choosing Draft sends the post to WordPress as a draft when the scheduled time arrives." },
    ],
    guides: [{ href: "/guides/cross-post-blog-articles", label: "Cross-post articles with canonical URLs" }],
  },
  {
    slug: "medium-scheduler", key: "medium", name: "Medium",
    action: "Schedule Medium Stories",
    description: "Schedule Medium stories in Markdown with a title, tags, canonical URL and optional publication. 7-day free trial, no credit card required.",
    h1: "Schedule Medium stories in Markdown.",
    intro: "Connect Medium to PostDelegate with an integration token and schedule Markdown stories, optionally to a publication you can write to.",
    about: [
      "A Medium story needs a title. The body is written in Markdown, up to 100,000 characters, with optional tags (up to four) and an optional canonical URL for stories that first appeared elsewhere.",
      "Where the story ends up depends on one setting. With no publication selected, it is published publicly on your profile. With a publication selected, it is sent to the publication as a draft, so an editor can review it first.",
    ],
    steps: [
      { name: "Get a Medium integration token", text: "Create one from your Medium security settings, if your account still offers them. Medium decides who can create tokens and owns that screen. If your account cannot create one, the connection cannot be made." },
      { name: "Connect Medium", text: "On the calendar page choose Add Channel, then Medium. Paste the token into API key and save. Your name and avatar appear on the channel." },
      { name: "Write the story", text: "Choose Create Post and select the Medium channel. Enter a title of at least two characters and write the body in Markdown." },
      { name: "Add settings and schedule", text: "Optionally add a canonical URL, choose a publication and add up to four tags. Pick a date and time and choose Add to Calendar." },
    ],
    plan: ["Connect from Add Channel with a Medium integration token.", "Write the title and Markdown body in the composer.", "Optionally add tags, a canonical URL and a publication."],
    settings: [
      { label: "Title", note: "Required, at least 2 characters." },
      { label: "Canonical URL", note: "Optional. Use it when the story first appeared elsewhere." },
      { label: "Publication", note: "Optional. Choose one of the publications you can post to." },
      { label: "Tags", note: "Optional, up to 4." },
    ],
    limits: ["The connection needs a Medium integration token. Medium decides who can create tokens, so some accounts cannot connect.", "A story sent to a publication arrives as a draft for an editor, not as a published story."],
    docs: "/docs/channels/medium",
    faq: [
      { q: "Do I need a Medium integration token?", a: "Yes. PostDelegate connects to Medium with an integration token from your Medium security settings. Medium decides who can create tokens and owns that screen. If your account cannot create one, the connection cannot be made." },
      { q: "Does a scheduled Medium story go live or stay a draft?", a: "It depends on the Publication setting. With no publication selected, the story is published publicly on your profile. With a publication selected, it is sent to the publication as a draft so an editor can review it." },
    ],
    guides: [{ href: "/guides/cross-post-blog-articles", label: "Cross-post articles with canonical URLs" }],
  },
  {
    slug: "hashnode-scheduler", key: "hashnode", name: "Hashnode",
    action: "Schedule Hashnode Articles",
    description: "Schedule Hashnode articles in Markdown to your publication, with a subtitle, cover image, tags and canonical URL. 7-day free trial, no card required.",
    h1: "Schedule Hashnode articles to your publication.",
    intro: "Connect a Hashnode account to PostDelegate with an API key and schedule Markdown articles to one of your publications.",
    about: [
      "A Hashnode article always belongs to a publication, so PostDelegate loads the publications on your account and asks you to choose one. It also asks for at least one tag from Hashnode's tag list, because Hashnode requires it. The title needs at least six characters, and the subtitle and cover image are optional.",
      "The article body is written in Markdown, up to 10,000 characters. If the article first appeared on another site, add its address as the canonical URL so Hashnode knows where the original lives.",
    ],
    steps: [
      { name: "Generate a Hashnode token", text: "In your Hashnode account's developer settings, generate a personal access token. Hashnode calls it that and PostDelegate calls it the API key. Hashnode owns that screen, so its wording may change." },
      { name: "Connect Hashnode", text: "On the calendar page choose Add Channel, then Hashnode. Paste the token into API key and save. Your name and avatar appear on the channel." },
      { name: "Write the article", text: "Choose Create Post and select the Hashnode channel. Enter a title of at least six characters and write the body in Markdown." },
      { name: "Choose the publication and schedule", text: "Choose the publication, add at least one tag, and optionally a subtitle, cover image and canonical URL. Pick a date and time and choose Add to Calendar." },
    ],
    plan: ["Connect from Add Channel with a Hashnode personal access token.", "Write the title and Markdown body, and choose a publication.", "Add at least one tag, plus an optional subtitle, cover image and canonical URL."],
    settings: [
      { label: "Title", note: "Required, at least 6 characters." },
      { label: "Subtitle", note: "Optional, at least 2 characters." },
      { label: "Cover image", note: "Optional." },
      { label: "Canonical URL", note: "Optional. Use it when the article first appeared elsewhere." },
      { label: "Publication", note: "Required. Choose from the publications on your account." },
      { label: "Tags", note: "Required, at least one, picked from Hashnode's tag list." },
    ],
    limits: ["The account needs at least one publication. If none is listed, create one on Hashnode first.", "The article body is limited to 10,000 characters."],
    docs: "/docs/channels/hashnode",
    faq: [
      { q: "Do I need a Hashnode publication to schedule an article?", a: "Yes. Publication is a required setting, and the list comes from the publications on your Hashnode account. If the list is empty, create a publication on Hashnode first, then reopen the post." },
      { q: "Can I set a canonical URL on a Hashnode article?", a: "Yes. Canonical URL is an optional setting. Use it when the article first appeared on another site." },
    ],
    guides: [{ href: "/guides/cross-post-blog-articles", label: "Cross-post articles with canonical URLs" }],
  },
  {
    slug: "nostr-scheduler", key: "nostr", name: "Nostr",
    action: "Schedule Nostr Notes",
    description: "Schedule Nostr notes to public relays with a hex key, with images and video added as links and replies for follow-ups. 7-day free trial, no card.",
    h1: "Schedule Nostr notes to public relays.",
    intro: "Connect a Nostr identity to PostDelegate with its hex private key and schedule notes to a set of public relays.",
    about: [
      "Nostr has no accounts to sign in to, so a connection means handing PostDelegate a key that can sign notes for you. PostDelegate works out the public key, then looks up your profile name and picture on the relays. If it finds none, the channel is named No Name, and posting still works.",
      "When a note goes out, PostDelegate sends it to nos.lol, relay.damus.io, relay.snort.social, temp.iris.to and vault.iris.to. The note counts as published when a relay accepts it, and the link in your calendar points to the note on primal.net.",
    ],
    steps: [
      { name: "Get your private key in hex", text: "Many Nostr clients and sites such as iris.to can show or convert your key to hex. It is a long string of letters a to f and numbers, not the nsec form." },
      { name: "Connect the identity", text: "On the calendar page choose Add Channel, then Nostr. Paste the hex key into Nostr private key and save." },
      { name: "Write the note", text: "Choose Create Post and select the Nostr channel. Write the text. Images and video are added to the note as plain URLs after your text. Add more entries to create replies to the first note." },
      { name: "Schedule it", text: "Pick a date and time and choose Add to Calendar. Use Save as draft to hold it back, or Post now to send it right away." },
    ],
    plan: ["Connect from Add Channel with a hex private key.", "Write the note, with images and video added as URLs after the text.", "Add more entries to publish replies to the first note."],
    limits: ["Your private key controls your whole Nostr identity and is stored on the service so PostDelegate can sign notes. Consider a separate key pair just for scheduling.", "Nostr has no way to revoke a key, so only connect one you are comfortable with."],
    docs: "/docs/channels/nostr",
    faq: [
      { q: "Is it safe to give PostDelegate my Nostr private key?", a: "Your private key controls your whole Nostr identity, and PostDelegate needs it to sign notes for you, so it is stored on the service. If that is more than you want to hand over, create a separate key pair just for scheduling. Nostr has no way to revoke a key, so only connect one you are comfortable with." },
      { q: "Which relays does PostDelegate publish to?", a: "Each note is sent to nos.lol, relay.damus.io, relay.snort.social, temp.iris.to and vault.iris.to. The note counts as published when a relay accepts it." },
    ],
  },
  {
    slug: "lemmy-scheduler", key: "lemmy", name: "Lemmy",
    action: "Schedule Lemmy Posts",
    description: "Schedule Lemmy posts to one or more communities on your instance, with a title per community, an optional link and a cover image. 7-day free trial, no card.",
    h1: "Schedule Lemmy posts to your communities.",
    intro: "Connect to a Lemmy instance with your username and password and schedule posts to one or more communities.",
    about: [
      "Lemmy is made of separate instances, so PostDelegate asks which one you use, for example https://lemmy.world, along with your username or email and password. Each post goes to one or more communities, and every community needs its own title.",
      "A post can carry up to 10,000 characters of text and an optional link. The first image becomes the cover, as a PNG, JPG or GIF. If the instance rate-limits PostDelegate, the post is retried later, and a post that cannot go out fails with a readable reason.",
    ],
    steps: [
      { name: "Connect to your instance", text: "On the calendar page choose Add Channel, then Lemmy. Enter the instance address starting with http:// or https://, your username or email, and your password. PostDelegate signs in to the instance and shows your account on the channel." },
      { name: "Write the post", text: "Choose Create Post and select the Lemmy channel. Write the text and, if you like, attach an image. The first image is used as the cover." },
      { name: "Choose communities and titles", text: "Choose one or more communities. Each community needs its own title of at least two characters. Add an optional link in URL." },
      { name: "Schedule it", text: "Pick a date and time and choose Add to Calendar. Use Save as draft to review it first, or Post now." },
    ],
    plan: ["Connect with your instance address, username and password.", "Choose one or more communities and give each its own title.", "Add up to 10,000 characters of text, a cover image and an optional link."],
    settings: [
      { label: "Community", note: "Required. Choose one or more communities. Each one needs its own title." },
      { label: "Title", note: "Required, at least 2 characters, one per community." },
      { label: "URL", note: "Optional link to attach to the post." },
    ],
    limits: ["Lemmy has no app passwords, so you connect with your real account password. It is encrypted before it is stored.", "A post fails with a readable reason if your account is banned, the community no longer exists, or the instance blocks a link in the post."],
    docs: "/docs/channels/lemmy",
    faq: [
      { q: "Can I post to several Lemmy communities at once?", a: "Yes. Choose one or more communities in the Community setting. Each community needs its own title, so the same post can be titled differently for each one." },
      { q: "Is my Lemmy password stored?", a: "Lemmy has no app passwords, so you connect with your real account password. It is encrypted before it is stored, and you can change it later with Update Credentials in the channel's menu." },
    ],
  },
  {
    slug: "telegram-scheduler", key: "telegram", name: "Telegram",
    action: "Schedule Telegram Posts",
    description: "Schedule Telegram posts to your channel or group with photos, videos and albums. Add @PostDelegateBot and send one command. 7-day free trial, no card.",
    h1: "Schedule posts to your Telegram channel.",
    intro: "Add @PostDelegateBot to a Telegram channel or group, send one connect command, then schedule messages with text, photos, videos and files.",
    about: [
      "Telegram channels are a direct line to an audience, and groups are where communities talk. PostDelegate sends each scheduled post as a message from @PostDelegateBot, so announcements, links and media go out at the time you set without anyone online to press send.",
      "Text can run to 4,096 characters, with bold and underline kept and links pasted as plain URLs. One photo, video or file is sent with your text as its caption, and several attachments go out as an album of up to 10. With an attachment Telegram limits the caption to 1,024 characters. Follow-up entries are sent as replies to the first message.",
    ],
    steps: [
      { name: "Add the bot to your chat", text: "In Telegram, add @PostDelegateBot to your channel or group. In a channel, make it an admin that can post messages; only admins can post in channels. Use the Telegram app on your phone or computer for this, because the web version does not let you make a bot a channel admin." },
      { name: "Start the connection", text: "In PostDelegate, choose Add Channel on the calendar page, then Telegram, and choose Connect Telegram. PostDelegate shows a short command such as /connect AB12." },
      { name: "Send the command", text: "Copy the command and send it as a message in the channel or group. PostDelegate spots it within a few seconds and the chat appears on your calendar. If the bot is an admin, it removes the command for you." },
      { name: "Write and schedule", text: "Choose Create Post, select the Telegram chat, write the message and attach photos, videos or files. Pick a date and time and choose Add to Calendar." },
    ],
    plan: ["Add @PostDelegateBot to a channel or group, then connect from Add Channel.", "Write a message with bold or underlined text, links and attachments.", "Add follow-up entries to send replies to the first message."],
    settings: [
      { label: "Text", note: "Up to 4,096 characters. With an attachment, Telegram limits the caption to 1,024 characters." },
      { label: "Attachments", note: "Photos, videos or other files. Up to 10 items per album; more are sent as further albums." },
    ],
    limits: ["Channels need @PostDelegateBot as an admin that can post. Telegram's web version cannot appoint a bot as channel admin, so use the phone or desktop app for that step.", "Posts come from @PostDelegateBot, not from your own Telegram account."],
    docs: "/docs/channels/telegram",
    faq: [
      { q: "Do I need to give PostDelegate my Telegram password or phone number?", a: "No. You add @PostDelegateBot to your channel or group and send a short connect command there. PostDelegate never asks for your Telegram login." },
      { q: "Why can't I add the bot as a channel admin on Telegram Web?", a: "Telegram's web version does not offer that option. Open the Telegram app on your phone or computer, make @PostDelegateBot an admin of the channel, then finish connecting from PostDelegate in any browser. Groups can be connected from the web." },
      { q: "Can I post to a private Telegram channel or group?", a: "Yes. The bot works in private and public chats. It only needs to be a member of the group, or an admin of the channel, before you send the connect command." },
    ],
  },
  {
    demo: { href: "/demo#slack", label: "Try a Slack announcement" },
    slug: "slack-scheduler", key: "slack", name: "Slack",
    action: "Schedule Slack Messages",
    title: "How to Schedule a Message in Slack | PostDelegate",
    description: "Schedule a Slack message with the icon next to send, then find it in Drafts & sent, under Scheduled. Or plan Slack with your other channels in PostDelegate.",
    h1: "How to schedule a message in Slack.",
    intro: "Yes, you can schedule messages in Slack itself. On desktop, click the schedule icon next to the send icon; on mobile, tap and hold the send icon. Scheduled messages wait under Drafts & sent, in the Scheduled tab. PostDelegate is for Slack messages that belong on one calendar with your other channels. It schedules messages, not meetings or appointments.",
    nativeHowTo: {
      title: "Schedule a message in Slack itself",
      intro: "For a one-off message you don't need another tool. These steps are from Slack's Help Center.",
      sections: [
        { heading: "On desktop", steps: [
          "Open the channel or DM you want to send the message to.",
          "Click the message field and type your message. Add attachments, emoji, mentions or formatting if you like.",
          "Click the schedule icon next to the send icon to schedule it for later.",
        ] },
        { heading: "On mobile", steps: [
          "Open the channel, DM or thread.",
          "Tap the message field and type your message.",
          "Tap and hold the paper plane icon to schedule it for later.",
        ] },
        { heading: "See, edit or delete scheduled messages", steps: [
          "On desktop, click Drafts & sent at the top of your sidebar. On mobile, tap Drafts & Sent at the top of the Home tab.",
          "Open the Scheduled tab.",
          "On desktop, hover over a message to see its options, like editing or deleting it. On mobile, tap and hold a message to edit, reschedule, send, cancel or delete it.",
        ] },
        { heading: "Recurring messages with a workflow", steps: [
          "On desktop, click Agents & tools in the sidebar, then select Templates under Workflows.",
          "Select the Send a scheduled message template.",
          "Click the first pencil icon, set the date and time the workflow starts, choose a frequency and click Save.",
          "Click the second pencil icon, pick the channel and write the message.",
          "Click Finish Up, name the workflow, click Next, then Publish.",
        ] },
      ],
      sourcesLabel: "Sources (Slack Help Center):",
      sources: [
        { label: "Send, schedule, and draft messages", href: "https://slack.com/help/articles/201457107-Send-schedule-and-draft-messages" },
        { label: "Automations: Schedule recurring messages in a channel", href: "https://slack.com/help/articles/23814859584659-Automations--Schedule-recurring-messages-in-a-channel" },
      ],
    },
    fitTitle: "When PostDelegate fits better",
    fitPoints: [
      "The same announcement goes to Slack and to community channels like Discord or Telegram from one post, with the text adjusted for each.",
      "Several people write announcements, and an approver should check each one before it reaches the channel.",
      "An assistant such as Claude or ChatGPT drafts the announcement over MCP, and with approval for AI-created posts on, it waits in Approvals until a person approves it.",
      "The message should come from an app, not from your own Slack account.",
      "Follow-up entries are sent as replies in a thread automatically, so the details sit under the announcement.",
    ],
    about: [
      "Slack is a workplace chat app, and scheduled messages are useful for announcements, reminders and updates that should land at a set time. PostDelegate sends each post as a message to the channel you choose, and text uses Slack's own formatting.",
      "Messages appear from the PostDelegate app, not from your own Slack account. Add images as PNG, JPG or GIF. Video is not supported. Follow-up entries in a post are sent as replies in a thread under the first message.",
      "Each Slack workspace you add is its own channel on the calendar, and each post goes to the Slack channel you pick in its settings. The same post can go to your other channels too, with the text adjusted for each, so a release note reaches Slack and your public channels from one place.",
    ],
    steps: [
      { name: "Add PostDelegate to Slack", text: "On the calendar page choose Add Channel, then Slack. Choose the workspace and allow PostDelegate. It asks to see the workspace's channels and members, join public channels and post messages. You need to be allowed to add apps to the workspace." },
      { name: "Write the message", text: "Choose Create Post and select the Slack workspace. Write the message with Slack's formatting and add PNG, JPG or GIF images if you like." },
      { name: "Pick the Slack channel", text: "Choose the Slack channel to post to. PostDelegate joins a public channel on its own before posting." },
      { name: "Schedule it", text: "Pick a date and time and choose Add to Calendar. Add more entries to send follow-ups as thread replies." },
    ],
    plan: ["Add PostDelegate to a workspace from Add Channel.", "Write a message and choose the Slack channel it goes to.", "Add follow-up entries to send replies in a thread."],
    settings: [
      { label: "Channel", note: "Required. Choose the Slack channel to post to. PostDelegate joins a public channel on its own before posting." },
    ],
    limits: ["PostDelegate cannot join private channels by itself. Invite the PostDelegate app to the channel in Slack, then pick it again.", "Messages are sent from the PostDelegate app, not your own Slack account."],
    docs: "/docs/channels/slack",
    faq: [
      { q: "Does the message come from my own Slack account?", a: "No. Posts appear from the PostDelegate app, not from your own Slack account." },
      { q: "Can I schedule a message to a private Slack channel?", a: "Yes, with one extra step. PostDelegate cannot join private channels by itself, so invite the PostDelegate app to the channel in Slack, then pick the channel again in the post settings." },
      { q: "How do I schedule a message in Slack?", a: "On desktop, open the channel or DM, type your message and click the schedule icon next to the send icon. On mobile, open the channel, DM or thread, type your message and tap and hold the paper plane icon to schedule it for later." },
      { q: "How do I see scheduled messages in Slack?", a: "Click Drafts & sent at the top of your Slack sidebar and open the Scheduled tab. On mobile, tap Drafts & Sent at the top of the Home tab, then Scheduled. Messages scheduled through PostDelegate are on your PostDelegate calendar instead, next to the same announcement on your other channels." },
      { q: "Can I schedule a recurring message in Slack?", a: "Yes. In Slack, use the Send a scheduled message workflow template and choose a frequency. In PostDelegate, use Repeat Post Every to send the same message every set number of days." },
      { q: "Does PostDelegate schedule Slack meetings or appointments?", a: "No. PostDelegate schedules messages to Slack channels. It does not book meetings or appointments." },
    ],
    guides: [{ href: "/guides/slack-scheduled-announcements", label: "How to schedule announcements to Slack channels" }],
  },
  {
    slug: "discord-scheduler", key: "discord", name: "Discord",
    action: "Schedule Discord Messages",
    description: "Schedule Discord messages to any channel in your server with the PostDelegate bot, and see every scheduled message on one calendar. 7-day free trial, no card.",
    h1: "Schedule Discord messages to your server.",
    intro: "Discord has started adding scheduled messages, but its help center still lists them as a beta that only a random group of users gets. PostDelegate schedules Discord messages today: add the PostDelegate bot to a server you manage, pick the channel and the time, and see every scheduled message on your calendar.",
    nativeHowTo: {
      title: "Scheduled messages in Discord itself",
      intro: "Discord's update of November 19, 2026 says you can press the plus button next to the message box, the one you use to add attachments, to schedule a message for the future. Discord's Beta Programs FAQ lists scheduled messages, in DMs and channels, as a beta feature. A small, randomly selected group of users gets it, you can't sign up for it, and support can't add you. If you don't see the option, you are not in that group.",
      sections: [
        { heading: "If you have the feature", steps: [
          "Open the DM or channel you want to send the message to.",
          "Press the plus button next to the message box, the one you use to add attachments.",
          "Schedule the message for the time you want.",
        ] },
      ],
      sourcesLabel: "Sources (Discord):",
      sources: [
        { label: "Discord Update: November 19, 2026", href: "https://discord.com/blog/discord-update-november-19-2026" },
        { label: "Discord's Beta Programs FAQ", href: "https://support.discord.com/hc/en-us/articles/42536197426071-Discord-s-Beta-Programs-FAQ" },
      ],
    },
    fitTitle: "When PostDelegate fits better",
    fitPoints: [
      "You don't have Discord's scheduled messages yet, or the message should come from a bot rather than your own account.",
      "You want to see every scheduled announcement at once, on a calendar with Day, Week, Month and List views.",
      "You run several servers. Each server is its own channel in PostDelegate, and one post can go to several of them, with its own Discord channel for each.",
      "You post to announcement channels and want the details in a thread under the announcement, with @here or @everyone when it matters.",
      "Community reminders repeat, such as a weekly call, and should go out every set number of days without being set up again.",
    ],
    about: [
      "Discord servers run on announcements: patch notes, event reminders, stream alerts and the weekly community call. PostDelegate sends each scheduled post as a message from its bot to the channel you choose, so the announcement goes out on time without anyone online to press send.",
      "Text can run to 1,980 characters, and bold, underline, headings, bullet lists and links are kept as Discord Markdown. Images and videos are uploaded as files with the message, up to Discord's 10 per message. You can mention members, @here and @everyone. Follow-up entries go into one thread on your message.",
      "In an announcement channel the message is posted but not published to servers that follow the channel, so press Publish on it in Discord if you rely on followers. To change the name the bot shows in your server, choose Change Bot Nickname in the channel's menu on the calendar page.",
    ],
    steps: [
      { name: "Add the bot to your server", text: "On the calendar page choose Add Channel, then Discord. Choose the server and approve. You need the Manage Server permission there. The bot is allowed to send messages, create threads and send messages in threads." },
      { name: "Write the message", text: "Choose Create Post and select the Discord server. Write the message with bold, headings, lists and links, and attach images or videos if you like." },
      { name: "Pick the Discord channel", text: "Choose the channel to post to in the post settings. Pick a text or announcement channel. For a private channel, give the bot access to it in Discord first." },
      { name: "Schedule it", text: "Pick a date and time and choose Add to Calendar. Use Add comment to post follow-ups in a thread under the first message." },
    ],
    plan: ["Add the PostDelegate bot to a server from Add Channel.", "Write a message with Markdown, media and mentions.", "Choose the Discord channel each post goes to."],
    settings: [
      { label: "Channel", note: "Required. Choose a text or announcement channel in the server. Forum channels show in the list but cannot take messages." },
      { label: "Text", note: "Up to 1,980 characters, with bold, underline, headings, bullet lists and links kept as Discord Markdown." },
      { label: "Attachments", note: "Images or videos, uploaded as files with the message. Discord takes up to 10 files per message." },
    ],
    limits: ["Private channels need the bot added in Discord, with permission to view the channel and send messages.", "Messages are sent from the PostDelegate bot, not your own Discord account."],
    docs: "/docs/channels/discord",
    faq: [
      { q: "Does the message come from my own Discord account?", a: "No. Posts are sent by the PostDelegate bot that you add to your server. PostDelegate never posts as your personal Discord account." },
      { q: "Can I post to a private Discord channel?", a: "Yes. The bot cannot see private channels by default. In Discord, open the channel's settings, then Permissions, and add the PostDelegate bot with View Channel and Send Messages. Then pick the channel in the post settings." },
      { q: "Can I mention members or @everyone?", a: "Yes. In the Discord version of the post, type @ and at least two letters to pick a server member, @here or @everyone. Whether an @here or @everyone mention notifies people depends on the bot's permissions in your server." },
      { q: "Can I schedule to several Discord servers?", a: "Yes. Each server is its own channel in PostDelegate. Add Discord once per server, then select several servers in one post and choose the Discord channel for each." },
      { q: "Can you schedule messages on Discord?", a: "Yes. Discord is adding scheduled messages through the plus button next to the message box, but its help center lists the feature as a beta for a small, randomly selected group of users. With PostDelegate you can schedule Discord messages without the beta: add the PostDelegate bot to a server you manage and schedule messages to the channel you pick." },
      { q: "How do I see scheduled Discord messages?", a: "On the PostDelegate calendar. Each server you connect is its own channel there, and you can rename it to the server's name, so you can see what is due in each server. You can move a scheduled message back to draft at any time before it goes out." },
      { q: "Can I schedule a recurring Discord message?", a: "Yes. Use Repeat Post Every to send the same message every set number of days, such as a weekly reminder for a community call. A repeating post appears on the calendar once per repetition." },
    ],
    guides: [{ href: "/guides/discord-announcement-scheduling", label: "How to schedule Discord announcements" }],
  },
  {
    slug: "dribbble-scheduler", key: "dribbble", name: "Dribbble",
    action: "Schedule Dribbble Shots",
    description: "Schedule Dribbble shots with a title, description and one image, cropped to Dribbble's size for you. Sign in with Dribbble. 7-day free trial, no card.",
    h1: "Schedule Dribbble shots to your profile.",
    intro: "Connect Dribbble by signing in with Dribbble and publish scheduled shots, each with a title and one image.",
    about: [
      "Dribbble is a showcase for designers, and each PostDelegate post becomes one shot with exactly one image. The title you set is the title of the shot, and the post text becomes its description. Video and MP4 files are not supported.",
      "Images are cropped from the centre to 800x600, or to 400x300 for smaller images, and the minimum size is 400x300. GIFs are not cropped, so they must already be exactly 400x300 or 800x600. Check the crop in the preview before you schedule.",
    ],
    steps: [
      { name: "Sign in with Dribbble", text: "On the calendar page choose Add Channel, then Dribbble. Sign in with Dribbble and approve the permissions. PostDelegate asks to read your public profile and to upload shots." },
      { name: "Create the post", text: "Choose Create Post and select the Dribbble channel. Attach exactly one image of at least 400x300, and write the shot description as the post text." },
      { name: "Add the title", text: "Enter the shot title. It is the one required Dribbble setting." },
      { name: "Schedule it", text: "Pick a date and time and choose Add to Calendar. Use Save as draft to hold it back." },
    ],
    plan: ["Sign in with Dribbble from Add Channel.", "Attach one image per shot, at least 400x300.", "Write the description as the post text and set the shot title."],
    settings: [
      { label: "Title", note: "Required. The title of the shot." },
    ],
    limits: ["Dribbble only lets accounts with upload rights publish shots publicly, so check that yours can upload shots before you schedule.", "Each post is one image. Video and MP4 files are not supported."],
    docs: "/docs/channels/dribbble",
    faq: [
      { q: "What size should my Dribbble image be?", a: "At least 400x300. Images are cropped from the centre to 800x600, or to 400x300 for smaller images. GIFs are not cropped, so they must already be exactly 400x300 or 800x600." },
      { q: "Can I schedule more than one image per shot?", a: "No. Each post becomes a shot with exactly one image, and video and MP4 files are not supported." },
    ],
  },
  {
    slug: "twitch-scheduler", key: "twitch", name: "Twitch",
    action: "Schedule Twitch Chat Messages",
    description: "Schedule Twitch chat messages and highlighted announcements to your channel's chat, with a colour you choose. 7-day free trial, no credit card needed.",
    h1: "Schedule Twitch chat messages and announcements.",
    intro: "Connect a Twitch channel by signing in with Twitch and send scheduled chat messages or announcements to your channel's chat.",
    about: [
      "Twitch is a live-streaming platform, and a scheduled message is a way to put a reminder, a schedule or a link in chat at a set time. Each post is sent to your channel's chat from your own Twitch account, up to 500 characters of text.",
      "You can send a regular chat message or an announcement, which Twitch highlights in chat. For an announcement you can choose Primary, Blue, Green, Orange or Purple. Messages are text only, so images and video are not sent.",
    ],
    steps: [
      { name: "Sign in with Twitch", text: "On the calendar page choose Add Channel, then Twitch. Sign in with Twitch and approve the permissions. PostDelegate asks to read and write chat messages and to manage announcements in your chat." },
      { name: "Write the message", text: "Choose Create Post and select the Twitch channel. Write the message, up to 500 characters of text." },
      { name: "Choose message type and colour", text: "Set Message Type to Chat Message, the default, or Announcement. For an announcement, pick the Announcement Color." },
      { name: "Schedule it", text: "Pick a date and time and choose Add to Calendar. Follow-up entries are sent as replies to the first message, or as further announcements when Announcement is chosen." },
    ],
    plan: ["Sign in with Twitch from Add Channel.", "Write a chat message of up to 500 characters.", "Choose Chat Message or Announcement, and a colour for announcements."],
    settings: [
      { label: "Message Type", note: "Chat Message (the default) or Announcement. An announcement is highlighted in chat." },
      { label: "Announcement Color", note: "Shown for announcements. Primary (the default), Blue, Green, Orange or Purple." },
    ],
    limits: ["Messages are text only. Images and video are not sent.", "If Twitch stops accepting the saved sign-in, the channel asks you to reconnect and scheduled messages will not send until you do."],
    docs: "/docs/channels/twitch",
    guides: [{ href: "/guides/twitch-and-kick-chat-announcements", label: "Twitch chat announcements" }],
    faq: [
      { q: "Can I schedule Twitch announcements as well as chat messages?", a: "Yes. Set Message Type to Announcement and choose a colour: Primary, Blue, Green, Orange or Purple. Announcements are highlighted in chat." },
      { q: "Does the message come from my own Twitch account?", a: "Yes. Each post is sent to your channel's chat from your own Twitch account, as text of up to 500 characters." },
    ],
  },
  {
    slug: "kick-scheduler", key: "kick", name: "Kick",
    action: "Schedule Kick Chat Messages",
    description: "Schedule Kick chat messages of up to 500 characters to your channel's chat after signing in with Kick. 7-day free trial, no credit card required.",
    h1: "Schedule Kick chat messages to your channel.",
    intro: "Connect a Kick channel by signing in with Kick and send scheduled text messages to your channel's chat.",
    about: [
      "Kick is a live-streaming platform. Connecting it lets PostDelegate send a scheduled message to your channel's chat, which is handy for a recurring reminder, a link or a schedule note at a time you choose.",
      "Each post is sent as a chat message of up to 500 characters. Messages are text only, so images and video are not sent. Follow-up entries in a post are sent as replies to the first message. Kick has no extra post settings.",
    ],
    steps: [
      { name: "Sign in with Kick", text: "On the calendar page choose Add Channel, then Kick. Sign in with Kick and approve the permissions. PostDelegate asks to read your user and channel details and to write chat messages." },
      { name: "Write the message", text: "Choose Create Post and select the Kick channel. Write the message, up to 500 characters of text." },
      { name: "Add replies if you need them", text: "Add more entries to the post if you want follow-ups. They are sent as replies to the first message." },
      { name: "Schedule it", text: "Pick a date and time and choose Add to Calendar. Use Save as draft to hold it back, or Post now to send it right away." },
    ],
    plan: ["Sign in with Kick from Add Channel.", "Write a chat message of up to 500 characters.", "Add follow-up entries to send replies to the first message."],
    limits: ["Messages are text only. Images and video are not sent.", "If Kick stops accepting the saved sign-in, the channel asks you to reconnect and scheduled messages will not send until you do."],
    docs: "/docs/channels/kick",
    faq: [
      { q: "Can I send images or video to Kick chat?", a: "No. Messages are text only, up to 500 characters, and images and video are not sent." },
      { q: "Can I send a follow-up message after the first one?", a: "Yes. Add more entries to the post, and they are sent as replies to the first message." },
    ],
  },
  {
    slug: "listmonk-scheduler", key: "listmonk", name: "Listmonk",
    action: "Schedule Email Campaigns",
    description: "Schedule Listmonk email campaigns to a list from PostDelegate, with a subject, preview text and template. 7-day free trial, no credit card required.",
    h1: "Schedule Listmonk email campaigns.",
    intro: "Send an email campaign through your own self-hosted Listmonk when a post goes out.",
    about: [
      "Listmonk is newsletter software you host yourself. Connecting it lets PostDelegate create a campaign in your Listmonk and start it on a schedule, so a newsletter can sit on the same calendar as the social posts that announce it.",
      "The editor writes HTML, and you put pictures inside the content where they should appear, using images from the media library. Attachments are not sent. You choose the subject, the preview text shown beside it in many inboxes, the list and an optional template.",
    ],
    steps: [
      { name: "Check your Listmonk", text: "You need a running Listmonk reachable from the internet over http:// or https://, and a Listmonk username and password that can read settings and lists and create campaigns." },
      { name: "Connect Listmonk", text: "On the calendar page choose Add Channel, then ListMonk. Enter the URL of your Listmonk, your username and your password, then save. PostDelegate reads your Listmonk settings to check the details and uses your site name as the channel name." },
      { name: "Write the campaign", text: "Choose Create Post and select the Listmonk channel. Enter the subject, optional preview text, and write the email body as HTML." },
      { name: "Choose list and template, then schedule", text: "Choose the list, and a template or Default. Pick a date and time and choose Add to Calendar. Send a test through Listmonk itself first." },
    ],
    plan: ["Connect your own Listmonk with its URL, username and password.", "Write the email as HTML, with a subject and preview text.", "Choose the list and an optional template."],
    settings: [
      { label: "Subject", note: "Required. The email subject." },
      { label: "Preview", note: "The preview text shown next to the subject in many inboxes." },
      { label: "List", note: "Required. Choose from the lists in your Listmonk." },
      { label: "Template", note: "Optional. Choose a Listmonk template, or Default." },
    ],
    limits: ["Publishing starts the campaign. When the post goes out, PostDelegate creates a regular campaign on your chosen list and sets it to running, which sends it.", "Use a PostDelegate draft to hold a campaign back, and send a test through Listmonk itself first."],
    docs: "/docs/channels/listmonk",
    faq: [
      { q: "Does PostDelegate send the email itself?", a: "No. PostDelegate creates a regular campaign in your own Listmonk and sets it to running, and your Listmonk sends it. Use a draft in PostDelegate to hold a campaign back, and send a test through Listmonk first." },
      { q: "Can I attach files to a Listmonk campaign?", a: "No. Attachments are not sent. Put pictures inside the HTML content where they should appear, using images from the media library." },
    ],
  },
  {
    slug: "mastodon-scheduler", key: "mastodon", name: "Mastodon",
    action: "Schedule Mastodon Posts",
    description: "Schedule Mastodon posts and threads with images or a video on mastodon.social, connected with Mastodon sign-in. 7-day free trial, no credit card required.",
    h1: "Schedule Mastodon posts and threads.",
    intro: "Connect a mastodon.social account to PostDelegate by signing in with Mastodon, then schedule posts and threads with images or a video.",
    about: [
      "A Mastodon post is up to 500 characters with up to four images or one video. PostDelegate keeps the text and media together with the planned post, publishes it as a public post at the time you pick, and turns extra entries into a thread of replies.",
      "You connect through Mastodon's own sign-in, so PostDelegate never sees your password. PostDelegate connects accounts on mastodon.social. When a post has a video, PostDelegate waits until Mastodon has finished processing it before the post goes out. Put a video in the first post; replies don't wait for processing.",
    ],
    steps: [
      { name: "Sign in with Mastodon", text: "On the calendar page choose Add Channel, then Mastodon. Sign in to your mastodon.social account and approve the permissions PostDelegate asks for: reading your profile, publishing posts and uploading media." },
      { name: "Write the post", text: "Choose Create Post and select the Mastodon channel. Write up to 500 characters and add up to four images or one video." },
      { name: "Add a thread if you need one", text: "Use Add post in a thread to add more entries. They are published as replies to the first post." },
      { name: "Schedule it", text: "Pick a date and time and choose Add to Calendar. Use Save as draft to hold it back, or Post now to publish right away." },
    ],
    plan: ["Sign in with Mastodon from Add Channel.", "Write up to 500 characters with up to four images or one video.", "Add more entries to publish a thread of replies."],
    limits: ["PostDelegate connects accounts on mastodon.social. Accounts on other Mastodon servers cannot be connected yet.", "Posts are published as public posts, limited to 500 characters with up to four images or one video."],
    docs: "/docs/channels/mastodon",
    faq: [
      { q: "Can I connect an account on another Mastodon server?", a: "Not yet. PostDelegate connects accounts on mastodon.social. Accounts on other Mastodon servers cannot be connected today." },
      { q: "Can I schedule a Mastodon thread?", a: "Yes. Add more entries to the post with Add post in a thread, and they are published as replies to the first post." },
    ],
  },
  {
    demo: { href: "/demo#google-business", label: "Try a Google Business update" },
    slug: "google-business-scheduler", key: "google_business", name: "Google Business Profile",
    action: "Schedule Google Business Profile Posts",
    title: "Google My Business Post Scheduler (GMB) | PostDelegate",
    description: "Yes, you can schedule Google My Business posts. Plan GMB updates, events and offers for your Google Business Profile on one calendar. 7-day free trial, no card.",
    h1: "Schedule Google My Business posts on your Business Profile.",
    intro: "Yes, you can schedule posts on Google My Business, which Google now calls Google Business Profile. Google lets you schedule a post in your Business Profile itself, and PostDelegate schedules your GMB updates, events and offers on one calendar with your other channels. Connect a business location with Google sign-in, then add an optional image and button.",
    nativeHowTo: {
      title: "How to schedule a post in Google Business Profile itself",
      intro: "For a single post you can schedule it in Google without another tool. These steps are from Google Business Profile Help.",
      sections: [
        { heading: "Schedule a post", steps: [
          "Go to your Business Profile and select Posts, then Add post.",
          "Choose the post type, Update, Offer or Event, and add the details.",
          "Turn on Schedule this post, then select the date and time you want the post to publish.",
          "To publish it again on a schedule, choose how often in the Repeats menu, such as weekly, monthly or a custom schedule.",
          "Select Post. To share it on more than one Business Profile, select the profiles, then select Post again. For one profile, select Skip.",
        ] },
        { heading: "Edit or delete a post", steps: [
          "Go to your Business Profile and select Posts.",
          "Next to the post, select More, then Edit or Delete.",
        ] },
      ],
      sourcesLabel: "Sources (Google Help):",
      sources: [
        { label: "Create & manage posts on your Business Profile", href: "https://support.google.com/business/answer/7342169?hl=en" },
        { label: "Business Profile: Definition", href: "https://support.google.com/google-ads/answer/2382892?hl=en" },
      ],
    },
    fitTitle: "When PostDelegate fits better",
    fitPoints: [
      "You manage several locations, or locations for clients. Each location is its own channel, and a client's channels can be grouped under a customer.",
      "Someone else should approve a post before it goes out, including a client who approves from a link without an account.",
      "You announce an offer or event on your Business Profile and on Facebook or Bluesky in the same post, with the text adjusted for each.",
      "You want each location's website clicks, phone calls, direction requests and map views in the same app as your post calendar.",
    ],
    about: [
      "A Google Business Profile post is up to 1,500 characters with one optional image. Pick a standard update, an event with a title and dates, or an offer with a title and dates, plus an optional coupon code, redeem link and terms. Add an optional button, such as Book or Learn more, that opens a link you choose, or Call (uses your business phone number). Videos are not supported.",
      "You connect through Google's own sign-in, then pick the business location to post to. In PostDelegate the connection is still called Google My Business. Each location is its own channel, so connect each location you manage. Signing in to PostDelegate with Google does not connect a Business Profile.",
      "Google reviews posts and rejects ones that break its content policies. If that happens to a post scheduled through PostDelegate, the post is marked as failed on the calendar with a note that Google rejected it, so you can change it and schedule it again.",
      "On the Analytics page each location has its own view, with website clicks, phone calls, direction requests and map views on desktop and mobile, as Google reports them, for the last 7, 30 or 90 days. Google does not report statistics for single posts.",
    ],
    steps: [
      { name: "Sign in with Google", text: "On the calendar page choose Add Channel, then Google My Business. Sign in with the Google account that manages the Business Profile and approve the permissions PostDelegate asks for: your basic profile and email address, and managing your Business Profile." },
      { name: "Pick the location", text: "Choose the business location to post to. To add another location, choose Add Channel again and pick it." },
      { name: "Write the post", text: "Choose Create Post and select the location. Write up to 1,500 characters, add one image if you want, and pick the post type and an optional button." },
      { name: "Schedule it", text: "Pick a date and time and choose Add to Calendar. Use Save as draft to hold it back, or Post now to publish right away." },
    ],
    plan: ["Sign in with Google from Add Channel and pick a business location.", "Write up to 1,500 characters with one optional image.", "Choose an update, an event or an offer, with an optional button."],
    settings: [
      { label: "Post Type", note: "Standard Update, Event or Offer. Defaults to Standard Update." },
      { label: "Call to Action", note: "Optional button: Book, Order Online, Shop, Learn More, Sign Up or Get Offer, with the link it opens. Without a link, no button is added. Or Call (uses your business phone number), which needs no link." },
      { label: "Event Details", note: "For events. The event title is required. Start and end dates are optional and default to the day the post goes out. For an event on a later day, set both dates. Start and end times are optional." },
      { label: "Offer Details", note: "For offers. An offer title and start and end dates are required. A coupon code, a redeem online link and terms and conditions are optional." },
    ],
    limits: ["Google only accepts posts for verified locations that the Google account you sign in with manages. Signing in to PostDelegate with Google does not connect a Business Profile.", "Each location gets at most one image per post. Videos are not supported, and extra entries in a post are not published."],
    docs: "/docs/channels/google-business",
    faq: [
      { q: "Can I connect more than one location?", a: "Yes. Each location is its own channel. Choose Add Channel, then Google My Business, once for each location you manage." },
      { q: "Does signing in to PostDelegate with Google connect my Business Profile?", a: "No. Google sign-in only opens your PostDelegate account. Connect the Business Profile from Add Channel." },
      { q: "Can I post a video to Google Business Profile?", a: "No. Each post takes one optional image. Videos are not supported." },
      { q: "Can you schedule posts on Google My Business?", a: "Yes. Google My Business is now called Google Business Profile, and when you create a post there you can turn on Schedule this post and pick the date and time. PostDelegate schedules GMB posts too: connect the location from Add Channel, write the post, pick a date and time and choose Add to Calendar." },
      { q: "How do I see my scheduled Google Business Profile posts?", a: "In PostDelegate, each location is its own channel on the calendar, so you can see what is scheduled for each one in Day, Week, Month or List view. Once a post is published, it stays on the calendar, with a link to it when Google returns one." },
      { q: "Can I schedule Google Business Profile events and offers?", a: "Yes. Set Post Type to Event and add the event title, or to Offer and add the offer title with its start and end dates. An offer can also carry a coupon code, a redeem link and terms." },
      { q: "What happens if Google rejects a scheduled post?", a: "Google reviews posts against its content policies. If it rejects one, PostDelegate marks the post as failed on the calendar with a note that Google rejected it. Change the post and schedule it again." },
      { q: "Does PostDelegate show Google Business Profile statistics?", a: "Yes. Each location has its own view on the Analytics page, with website clicks, phone calls, direction requests and map views, for the last 7, 30 or 90 days. Google does not report statistics for single posts. See [Analytics and reports](/docs/analytics)." },
    ],
    guides: [
      { href: "/guides/bulk-schedule-social-posts-csv", label: "How to bulk schedule social media posts from a CSV" },
      { href: "/guides/client-approval-workflow", label: "Social media approval workflow for agencies and clients" },
    ],
  },
];

// Pages of the networks that can be connected today, the ones translated into every language.
export const LIVE_SCHEDULERS = SCHEDULERS.filter((s) => AVAILABLE_NETWORKS.some((n) => n.key === s.key));
