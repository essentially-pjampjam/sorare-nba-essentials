/**
 * The manager's own Set Solo board: steps, entered teams and their players. Read only.
 * The website's server passes on exactly this text and no other question about an account.
 */
export const SOLO_BOARD_QUERY =
  "query SetSoloBoard { currentUser { setBoard(mode: CAREER, sport: NBA) { steps { id level ... on CareerStep { " +
  "target state maxLineupsCount pendingLineupsCount lockedLineupsCount remainingLineupsCount " +
  "myLineups { id ... on TaskLineupInterface { aasmState taskAppearances { " +
  "anyCard { slug pictureUrl } anyPlayer { slug } playerGameScore { anyGame { id } } game { id } upcomingGame { id } " +
  "score plain: score(withBonus: false) " +
  "powerBreakdownOrPowerPointsBreakdown { ... on PowerBreakdown { xpBasisPoints seasonBasisPoints scarcityBasisPoints collectionBasisPoints specialEditionCardsBasisPoints } } " +
  "} } } } } } } }";
