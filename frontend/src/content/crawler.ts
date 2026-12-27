// Who reads the page without anyone looking at it, by the user agent: a search engine that runs the page's code, a
// link preview, a program without a name. What costs work or a quota is never asked for them.

const CRAWLER =
  /bot[/-]|crawler|spider|slurp|Google-InspectionTool|externalhit|externalagent|Facebot|TelegramBot|Slackbot|WhatsApp\/|SkypeUriPreview/i

export const isCrawler = (userAgent: string): boolean => CRAWLER.test(userAgent)
