export function communityAuthor(
  displayName: string | null | undefined, owner: string, alias: (owner: string) => string,
): string {
  return displayName?.trim() || alias(owner);
}
