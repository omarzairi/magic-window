/**
 * The two logins must be different Spotify accounts: one plays music, the other
 * plays the podcast. If both logins are the same account, tell the user how to
 * switch on Spotify's page.
 */
export function checkAccounts(mainMe, magicMe) {
  if (mainMe.id === magicMe.id) {
    return {
      ok: false,
      message: 'That\'s your main account again. On Spotify\'s page click "Not you?" and log in with your second account.',
    };
  }
  return { ok: true };
}
