import type { ReactNode } from 'react';

interface PolaroidProps {
  src: string;
  alt: string;
  /** Button or link pinned to the corner of the photo. */
  action?: ReactNode;
  children: ReactNode;
}

const Polaroid = ({ src, alt, action, children }: PolaroidProps) => (
  <article className="pp-polaroid" data-reveal="">
    <div className="pp-polaroid__photo">
      <img src={src} alt={alt} loading="lazy" />
      {action}
    </div>
    <div className="pp-polaroid__cap">{children}</div>
  </article>
);

export default Polaroid;
