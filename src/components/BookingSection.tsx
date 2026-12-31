import {postgresWorkspace} from '@/lib/api/publicClient';
import { Button } from '@/components/ui/button';
import { CalendarCheck, Clock, Phone, MapPin, Stethoscope } from 'lucide-react';
import { SERVICE_HOURS } from '@/config/serviceHours';
import { CLINIC_PHONE, CLINIC_TEL } from '@/config/clinicContact';
import { publicClinicPhone,usePublicBusiness } from '@/lib/publicMedia';
import {useCommerceLocale} from '@/pages/account/AccountLocale';

const BookingSection = () => {
  const profile=usePublicBusiness().data;
  const {locale,t}=useCommerceLocale();
  const phone=publicClinicPhone(profile?.phone);
  const tel=phone?.href??CLINIC_TEL;
  const number=phone?.number??CLINIC_PHONE;
  const hours=locale==='bn-BD'?(profile?.hoursBn||profile?.hoursEn):(profile?.hoursEn||profile?.hoursBn);
  const mapQuery=profile?.address||'House 105/A, Road 02, Nirjon Residential Area, Nirala, Khulna, Bangladesh';
  return (
    <section id="contact" className="pp-sec">
      <div className="pp-wrap pp-contact">
        {/* Visit information */}
        <div>
          <div data-reveal="">
            <span className="pp-tag">
              <CalendarCheck />
              {t('Book a Visit','ভিজিটের অনুরোধ')}
            </span>
            <h2 className="pp-title">
              {t('Request an','অনুরোধ করুন')} <span className="pp-hl">{t('appointment','অ্যাপয়েন্টমেন্টের জন্য')}</span>
            </h2>
            <p className="pp-lead">
              {postgresWorkspace?t('Choose an available time online or call the clinic. Please wait for confirmation before visiting.',
                'অনলাইনে খালি সময় বেছে নিন অথবা ক্লিনিকে ফোন করুন। আসার আগে নিশ্চিতকরণের জন্য অপেক্ষা করুন।'):
                t('Contact the clinic to arrange a visit for your pet.','আপনার পোষা প্রাণীর জন্য ক্লিনিকে যোগাযোগ করুন।')}
            </p>
          </div>

          <div className="pp-callcard" data-reveal="">
            {postgresWorkspace&&<Button asChild className="pp-btn pp-btn--ghost"><a href="#vets">{locale==='bn-BD'?'অনলাইন অ্যাপয়েন্টমেন্টের সময় দেখুন':'View online appointment times'}</a></Button>}
            <h3>{t('Request a clinic visit by phone','ফোনে ভিজিটের অনুরোধ করুন')}</h3>
            <p>{t('Call during the listed service hours to ask about availability and arrange a visit.','সময় জানতে ও ভিজিটের অনুরোধ করতে ক্লিনিক খোলা থাকাকালীন ফোন করুন।')}</p>
            <Button asChild className="pp-btn">
              <a href={tel}><Phone /> {t('Call','ফোন করুন')} {number}</a>
            </Button>
          </div>

          {/* Map */}
          <div className="pp-map" data-reveal="">
            <iframe
              title="Priyo Pet & Vet Care location"
              src={'https://www.google.com/maps?q='+encodeURIComponent(mapQuery)+'&output=embed'}
              width="100%"
              height="100%"
              allowFullScreen
              loading="lazy"
            ></iframe>
          </div>
        </div>

        {/* Contact Info */}
        <div>
          <div data-reveal="">
            <h3 className="text-3xl">Contact Information</h3>
            <ul className="pp-info">
              <li>
                <Phone />
                <div>
                  <h4>Phone</h4>
                  <a href={tel}>{number}</a>
                </div>
              </li>
              <li>
                <MapPin />
                <div>
                  <h4>Location</h4>
                  <p>{mapQuery}</p>
                </div>
              </li>
              <li>
                <Clock />
                <div>
                  <h4>Operating Hours</h4>
                  {hours?<p className="whitespace-pre-line">{hours}</p>:SERVICE_HOURS.map(({ day, hours, closed }) => (
                    <p key={day} className={closed ? 'is-closed' : undefined}>
                      <span className={closed ? undefined : 'font-semibold'}>{day}:</span>{' '}
                      <span className="inline-block">{hours}</span>
                    </p>
                  ))}
                </div>
              </li>
            </ul>
          </div>

          {/* Emergency Notice */}
          <div className="pp-er">
            <Stethoscope />
            <h4>Emergency Services</h4>
            <p>For urgent pet emergencies, call us immediately at:</p>
            <a href={tel}>{number}</a>
            {hours?<p className="whitespace-pre-line">{hours}</p>:SERVICE_HOURS.map(({ day, hours }) => (
              <p key={day}>
                <span className="font-semibold">{day}:</span>{' '}
                <span className="inline-block">{hours}</span>
              </p>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};

export default BookingSection;
