export function isEmojiOnlyMessage(value: string) {
  const containsKeycap = /[#*0-9]\uFE0F?\u20E3/u.test(value);
  const text = value.trim().replace(/[#*0-9]\uFE0F?\u20E3/gu, '');
  if (!text && !containsKeycap) return false;

  let containsEmoji = containsKeycap;
  const remaining = Array.from(text).filter((character) => {
    const codePoint = character.codePointAt(0)!;
    const isEmoji = (codePoint >= 0x1f000 && codePoint <= 0x1faff) ||
      (codePoint >= 0x2600 && codePoint <= 0x27bf) ||
      (codePoint >= 0x2300 && codePoint <= 0x23ff) ||
      (codePoint >= 0x2b00 && codePoint <= 0x2bff);
    if (isEmoji) containsEmoji = true;
    return !isEmoji && codePoint !== 0xfe0e && codePoint !== 0xfe0f &&
      codePoint !== 0x200d && codePoint !== 0x20e3 &&
      !(codePoint >= 0xe0020 && codePoint <= 0xe007f);
  }).join('');

  return containsEmoji && remaining.trim().length === 0;
}
