/** Keeps an element in sight while it's being read aloud. */
export const follow = (reading: () => boolean) => (el: HTMLElement) => {
  if (reading()) el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}
