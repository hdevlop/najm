# Changelog

## 0.1.0 - unreleased

- `mathTokens`, with its `MathToken` and `MathPart` types: the fractions,
  powers, indices and roots in a plain text. Extracted from School's exam
  editor (`writingMath.ts` at e0747f37), with the same tokens and offsets.
- Nested brackets are read once each. In the original, every level doubled the
  time: twenty took a quarter of a second, thirty would take minutes.
