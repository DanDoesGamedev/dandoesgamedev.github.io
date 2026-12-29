// Release stage comes from the stored version alone.
// Full release = three numbers, 1.0.0 or above. Anything else is beta or below and is
// shown with "0." in front (1.1 -> 0.1.1). ddgd-version.js repeats this rule for the in-game tag.
export const isFullRelease = v => /^[1-9]\d*\.\d+\.\d+$/.test(v || '');
export const shownVersion = v => (isFullRelease(v) || v.startsWith('0.') ? v : `0.${v}`);
// The DDGD.io template's untouched title: not a game yet, so it is listed nowhere.
export const isPlaceholder = m => m?.title === 'New Game';
