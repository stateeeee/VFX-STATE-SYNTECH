/** Google's Gemini spark — the original full-colour logo (operator, 2026-12-07: "non solo
 *  l'outline animato … il logo originale di Gemini"), the same in day and night. The
 *  image is public/assets/gemini.png (128 px, transparent), cut from the reference
 *  Riccardo/marchio/gemini.png. The size comes from className (w-3 h-3 in the panel
 *  header pill), as the old animated outline did. */
export default function GeminiMark({ className }: { className?: string }) {
  return (
    <img
      src="/assets/gemini.png"
      alt=""
      aria-hidden="true"
      draggable={false}
      className={`shrink-0 object-contain select-none ${className ?? ''}`}
    />
  );
}
