import { useLayoutEffect, type RefObject } from 'react';

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** Centre of the paw's main pad, as a fraction of the mask height (see --paw in home.css). */
const PAD_CENTRE = 0.72;

/** Grows the hero photo from inside a paw print to full screen as `track` scrolls past. */
export function useHeroZoom(track: RefObject<HTMLElement>) {
  useLayoutEffect(() => {
    const el = track.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const part = (name: string) => el.querySelector<HTMLElement>(`.pp-zoom__${name}`);
    const stage = part('sticky');
    const text = part('text');
    const photo = part('photo');
    const shade = part('shade');
    const finale = part('finale');
    const image = photo?.querySelector('img');
    if (!stage || !text || !photo || !shade || !finale || !image) return;

    let frame = 0;
    const draw = () => {
      frame = 0;
      const width = stage.clientWidth;
      const height = stage.clientHeight;
      const progress = clamp(-el.getBoundingClientRect().top / (el.offsetHeight - height));
      const grow = clamp(progress / 0.78);

      const startSize = Math.min(height * 0.56, width * 0.86, 520);
      const endSize = Math.max(width * 1.7, height * 3);
      const size = startSize * (endSize / startSize) ** grow;
      const startTop = Math.min(text.offsetTop + text.offsetHeight + 34, height - startSize * 0.3);
      const startPad = startTop + startSize * PAD_CENTRE;
      const top = startPad + (height / 2 - startPad) * grow - size * PAD_CENTRE;

      const position = `50% ${top}px, 0 0`;
      const maskSize = `${size}px ${size}px, auto`;
      photo.style.maskPosition = position;
      photo.style.maskSize = maskSize;
      photo.style.webkitMaskPosition = position;
      photo.style.webkitMaskSize = maskSize;
      photo.style.setProperty('--full', String(clamp((progress - 0.58) / 0.2)));

      // Fit the whole photo to the paw at first, then to the screen, always covering the
      // visible part of the paw so no edge of the photo ever shows.
      const centre = top + size / 2 + (height / 2 - top - size / 2) * grow;
      const above = centre - Math.max(top, 0);
      const below = Math.min(top + size, height) - centre;
      const full = clamp((progress - 0.5) / 0.08);
      const cover = Math.max((2 * Math.max(above, below)) / height, Math.min(size / width, 1), full);
      image.style.transform = `translateY(${centre - height / 2}px) scale(${cover * 1.02})`;

      const leave = clamp(progress / 0.24);
      text.style.opacity = String(1 - leave);
      text.style.translate = `0 ${leave * -110}px`;
      text.style.pointerEvents = leave > 0.8 ? 'none' : '';
      shade.style.opacity = String(clamp((progress - 0.2) / 0.6) * 0.6);
      const arrive = clamp((progress - 0.72) / 0.18);
      finale.style.opacity = String(arrive);
      finale.style.translate = `0 ${(1 - arrive) * 60}px`;
    };
    const schedule = () => {
      frame ||= requestAnimationFrame(draw);
    };

    draw();
    window.addEventListener('scroll', schedule, { passive: true });
    // Also covers window resizes, late web fonts and the published heading.
    const resized = new ResizeObserver(schedule);
    resized.observe(stage);
    resized.observe(text);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      resized.disconnect();
    };
  }, [track]);
}
