import {
  GraduationCap,
  Briefcase,
  MapPin,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import doc1 from '../../public/doc1.png';
import doc2 from '../../public/doc2.png';
import doc3 from '../../public/doc3.png';

const doctors = [
  {
    name: 'Dr. Mrinmoiee Sarker',
    title: 'Pet Practitioner',
    details: [
      'Founding Partner, Priyo Pet & Vet Care, Khulna',
      'DVM (PSTU) | BVC Reg. No.: 5441',
    ],
    image: doc1,
  },
  {
    name: 'Dr. Palash Kumar Das',
    title: 'Pet Practitioner',
    details: [
      'DVM (BAU) | MS in Pharmacology',
      'District Training Officer',
      'Bagerhat, Khulna',
    ],
    image: doc2,
  },
  {
    name: 'Dr. Sumaiya Islam',
    title: 'Pet Practitioner',
    details: ['DVM (BSMRAU) | MS in Physiology', 'BVC Reg. No.: 6324'],
    image: doc3,
  },
];

/** A degree line (contains "DVM") gets a graduation cap, a place name
 *  (mentions "Khulna") gets a pin, everything else is a role line. */
function iconForLine(line: string): LucideIcon {
  if (line.includes('DVM')) return GraduationCap;
  if (line.includes('Khulna')) return MapPin;
  return Briefcase;
}

export default function DoctorCards() {
  return (
    <section id="vets" className="pp-sec pp-on-teal">
      <div className="pp-trail" data-reveal="" aria-hidden />
      <div className="pp-wrap">
        <div className="pp-head" data-reveal="">
          <span className="pp-tag">
            <Stethoscope />
            Our Team
          </span>
          <h2 className="pp-title">
            Meet Our <span className="pp-hl">Expert Veterinarians</span>
          </h2>
          <p className="pp-lead">
            Our team of dedicated veterinary professionals brings years of
            experience, advanced training, and genuine love for animals to provide
            the best possible care for your pets.
          </p>
        </div>

        <div className="pp-vets__grid">
          {doctors.map((doc, index) => (
            <article key={index} className="pp-vet" data-reveal="">
              <span className="pp-vet__badge">
                <ShieldCheck className="w-5 h-5" />
              </span>
              <img src={doc.image} alt={doc.name} className="pp-vet__photo" />
              <h3>{doc.name}</h3>
              <span className="pp-vet__role">{doc.title}</span>
              <ul>
                {doc.details.map((line, i) => {
                  const Icon = iconForLine(line);
                  return (
                    <li key={i}>
                      <Icon />
                      <span>{line}</span>
                    </li>
                  );
                })}
              </ul>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
