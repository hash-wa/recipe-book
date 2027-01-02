// Stops the page behind a sheet or dialog from scrolling (phones included, where
// overflow: hidden alone isn't enough). Returns a function that undoes it.
let locks = 0;
let saved = { y: 0, style: '' };

export function lockScroll(): () => void {
  if (locks++ === 0) {
    const b = document.body;
    saved = { y: window.scrollY, style: b.getAttribute('style') ?? '' };
    Object.assign(b.style, { position: 'fixed', top: `-${saved.y}px`, left: '0', right: '0', width: '100%', overflow: 'hidden' });
  }
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--locks === 0) {
      document.body.setAttribute('style', saved.style);
      window.scrollTo({ top: saved.y, behavior: 'instant' });
    }
  };
}
