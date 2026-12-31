// Opt in only at the source of a routine report. Unknown events stay in the inbox.
// Keep the original tags so receipts are still searchable by topic.
export const activityTag = "activity";
export function reportFlags(tags: string[], quiet: boolean) {
  return quiet ? { tags: [...tags, activityTag], isRead: true } : { tags, isRead: false };
}
