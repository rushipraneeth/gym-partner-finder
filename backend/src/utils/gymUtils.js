/**
 * Builds a case-insensitive regex matching a gymId while tolerating
 * leading/trailing whitespace and varying internal spacing.
 */
export const buildGymRegex = (gymId) => {
  if (!gymId || typeof gymId !== "string") return null;
  const tokens = gymId.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;
  const escapedTokens = tokens.map((token) =>
    token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  );
  return new RegExp(`^\\s*${escapedTokens.join("\\s+")}\\s*$`, "i");
};
