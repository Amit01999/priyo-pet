import { useRef } from 'react';
import { Button } from '@/components/ui/button';
import { ArrowRight, ArrowUpRight, Play, Plus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import Polaroid from '@/components/home/Polaroid';
import { useHeroZoom } from '@/components/home/useHeroZoom';
import { SERVICE_HOURS_SHORT, SERVICE_HOURS_TITLE } from '@/config/serviceHours';
import { featuredCampaignPath } from '@/content/campaigns/registry';
import { b2ImageSrcSet,localizedCopy,managedMediaUrl,usePublicBusiness,usePublicEditorial } from '@/lib/publicMedia';
import { useCommerceLocale } from '@/pages/account/AccountLocale';

const unsplash = (id: string, size: string) =>
  `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&q=80&${size}`;

/**
 * Free-licence Unsplash photos. They replace the CozyPaws images that were hotlinked from
 * polo-pecan-73837341.figma.site, which now all return 404. The hero image published from
 * the workspace still takes priority over `hero`.
 */
const IMAGES = {
  hero: unsplash('1450778869180-41d0601e046e', 'w=1800'),
  checkup: unsplash('1543466835-00a7907e9de1', 'w=640&h=660'),
  tips: unsplash('1537151625747-768eb6cf92b2', 'w=640&h=660'),
  happyPets: unsplash('1628009368231-7bb7cfcb0def', 'w=640&h=660'),
  alwaysHere: unsplash('1587300003388-59208cc962cb', 'w=640&h=660'),
  avatar: unsplash('1514888286974-6c03e2ca1dba', 'w=128&h=128'),
};

const scrollToVets = () =>
  document.getElementById('vets')?.scrollIntoView({ behavior: 'smooth' });

const ServiceHoursLines = () => {
  const {locale}=useCommerceLocale();
  const profile=usePublicBusiness().data;
  const hours=locale==='bn-BD'?(profile?.hoursBn||profile?.hoursEn):(profile?.hoursEn||profile?.hoursBn);
  return hours?<span className="block whitespace-pre-line">{hours}</span>:<>
    {SERVICE_HOURS_SHORT.map(({ day, hours }) => (
      <span key={day} className="block">
        {day}: {hours}
      </span>
    ))}
  </>;
};

const HeroSection = () => {
  const navigate = useNavigate();
  const zoom = useRef<HTMLDivElement>(null);
  useHeroZoom(zoom);
  const {locale}=useCommerceLocale();
  const content=usePublicEditorial().data;
  const heading=localizedCopy(content?.heading,locale);
  const description=localizedCopy(content?.description,locale);
  const hero=managedMediaUrl(content?.heroImage)??IMAGES.hero;
  const bookAppointment = () => navigate(featuredCampaignPath);

  return (
    <section id="home">
      {/* Scroll-driven stage: the photo starts inside a paw print and grows to fill the screen */}
      <div className="pp-zoom" ref={zoom}>
        <div className="pp-zoom__sticky">
          <div className="pp-zoom__text">
            <span className="pp-tag pp-tag--swing">🐾 Trusted Care in Khulna</span>
            <h1 className="pp-zoom__title">
              {heading||<>
                <span className="inline-block animate-word-pop delay-100">Expert</span>{' '}
                <span className="inline-block animate-word-pop delay-200">Veterinary</span>{' '}
                <span className="inline-block animate-word-pop delay-300">Care</span>{' '}
                <span className="inline-block animate-word-pop delay-400">with</span>{' '}
                <em className="pp-hl inline-block animate-word-pop delay-500">Love & Innovation</em>
              </>}
            </h1>
            <p className="pp-lead animate-fade-up delay-600">
              {description||"Khulna's trusted clinic for advanced treatments and heartfelt care."}
            </p>
            <div className="pp-zoom__cta animate-fade-up delay-700">
              <Button onClick={bookAppointment} className="pp-btn">
                Book an Appointment
                <ArrowRight />
              </Button>
              <Button variant="outline" onClick={scrollToVets} className="pp-btn pp-btn--ghost max-md:!hidden">
                Meet Our Vets
              </Button>
            </div>
          </div>

          <div className="pp-zoom__photo">
            <img src={hero} srcSet={b2ImageSrcSet(hero)} sizes="100vw" alt="Caring for every pet" />
            <div className="pp-zoom__shade" />
          </div>

          <div className="pp-zoom__finale">
            <h2>
              Because Every Pet
              <br />
              Deserves <span className="pp-hl">Exceptional Care</span>
            </h2>
          </div>
        </div>
      </div>

      <div className="pp-sec pp-paper">
        <div className="pp-wrap pp-board pp-board--4">
          <Polaroid
            src={IMAGES.checkup}
            alt="Complete health checkup"
            action={
              <button type="button" onClick={bookAppointment} aria-label="Book a health checkup" className="pp-round">
                <ArrowUpRight />
              </button>
            }
          >
            <div className="pp-polaroid__name">Complete Health Checkup</div>
            <div className="pp-polaroid__note">Preventive care for healthier lives.</div>
          </Polaroid>

          <Polaroid src={IMAGES.happyPets} alt="Happy pets and their people">
            <div className="pp-avatars">
              <img src={IMAGES.avatar} alt="" />
              <span><Plus className="w-4 h-4" /></span>
            </div>
            <div className="pp-polaroid__big">1000+</div>
            <div className="pp-polaroid__note">Happy Pets Treated</div>
          </Polaroid>

          <Polaroid src={IMAGES.alwaysHere} alt="Always here for your pet">
            <div className="pp-polaroid__name">{SERVICE_HOURS_TITLE}</div>
            <div className="pp-polaroid__note"><ServiceHoursLines /></div>
          </Polaroid>

          <Polaroid
            src={IMAGES.tips}
            alt="Watch pet care tips"
            action={
              <a
                href="https://www.facebook.com/priyopetbd"
                target="_blank"
                rel="noreferrer"
                aria-label="Watch pet care tips"
                className="pp-round"
              >
                <Play className="fill-current" />
              </a>
            }
          >
            <div className="pp-polaroid__name">Watch Pet Care Tips</div>
            <div className="pp-polaroid__note">Learn from our experienced veterinarians.</div>
          </Polaroid>
        </div>
      </div>
    </section>
  );
};

export default HeroSection;
