import { CLINIC_FACEBOOK, CLINIC_PHONE, CLINIC_TEL } from '@/config/clinicContact';

import { Phone, MapPin, Clock } from 'lucide-react';
import logo from '../../public/logo1.png';
import { SERVICE_HOURS } from '@/config/serviceHours';
import { managedMediaUrl,publicClinicPhone,usePublicBusiness } from '@/lib/publicMedia';
import {useCommerceLocale} from '@/pages/account/AccountLocale';

const Footer = () => {
  const profile=usePublicBusiness().data;
  const {locale}=useCommerceLocale();
  const phone=publicClinicPhone(profile?.phone);
  const hours=locale==='bn-BD'?(profile?.hoursBn||profile?.hoursEn):(profile?.hoursEn||profile?.hoursBn);
  const services = [
    'General Checkups',
    'Surgery & Emergency',
    'Pet Vaccinations',
    'Dental Care',
    'Grooming & Wellness',
    'Lab Testing',
  ];

  const quickLinks = [
    ['About Us', '/#about'],
    ['Pet Shop', '/shop'],
    ['Meet Our Vets', '/#vets'],
    ['Testimonials', '/#testimonials'],
    ['Contact the Clinic', '/#contact'],
  ];
  return (
    <footer className="pp-ftr relative bg-[#1a3d1a] text-white overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-32 -right-32 w-[26rem] h-[26rem] rounded-full bg-[#E86A10]/[0.08] blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute bottom-0 -left-24 w-[22rem] h-[22rem] rounded-full bg-white/[0.03] blur-3xl"
      />

      {/* Main Footer */}
      <div className="relative container mx-auto px-4 py-20">
        <div className="grid lg:grid-cols-4 md:grid-cols-2 gap-10">
          {/* Brand & Contact */}
          <div className="space-y-4">
            <div>
              <img src={managedMediaUrl(profile?.logoUrl)??logo} alt={profile?.displayName||'Priyo Pet & Vet Care'} className="h-16 w-auto rounded-lg" />
              <p className="text-sm text-white/50 mt-2">Khulna, Bangladesh</p>
            </div>

            <p className="text-white/60 leading-relaxed">
              Because your pets deserve the best care. We provide expert
              veterinary services with genuine compassion and love.
            </p>

            <div className="space-y-2.5 pt-1">
              <div className="flex items-center gap-2.5 text-sm text-white/70">
                <Phone className="w-4 h-4 text-[#E86A10] flex-shrink-0" />
                <a href={phone?.href??CLINIC_TEL}>{phone?.number??CLINIC_PHONE}</a>
              </div>
              <div className="flex items-start gap-2.5 text-sm text-white/70">
                <MapPin className="w-4 h-4 text-[#E86A10] flex-shrink-0 mt-0.5" />
                <span>{profile?.address||<>
                  House 105/A, Road 02, Nirjon Residential Area, Nirala,
                  <br /> Khulna, Bangladesh
                </>}</span>
              </div>
              <div className="flex items-start gap-2.5 text-sm text-white/70">
                <Clock className="w-4 h-4 text-[#E86A10] flex-shrink-0 mt-0.5" />
                <div className="space-y-1 leading-relaxed">
                  {hours?<p className="whitespace-pre-line">{hours}</p>:SERVICE_HOURS.map(({ day, hours, closed }) => (
                    <p key={day} className={closed ? 'text-[#E86A10] font-semibold' : undefined}>
                      <span className={closed ? undefined : 'font-medium text-white/90'}>{day}:</span>{' '}
                      <span className="inline-block">{hours}</span>
                    </p>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Services */}
          <div>
            <h4 className="font-serif-display text-lg mb-5">Our Services</h4>
            <ul className="space-y-2.5">
              {services.map((service, index) => (
                <li key={index}>
                  <a
                    href="/#contact"
                    className="text-white/60 hover:text-[#E86A10] transition-colors duration-200 text-sm"
                  >
                    {service}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          {/* Quick Links */}
          <div>
            <h4 className="font-serif-display text-lg mb-5">Quick Links</h4>
            <ul className="space-y-2.5">
              {quickLinks.map(([label, href], index) => (
                <li key={index}>
                  <a
                    href={href}
                    className="text-white/60 hover:text-[#E86A10] transition-colors duration-200 text-sm"
                  >
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h4 className="font-serif-display text-lg mb-5">Stay Connected</h4>
            <a href={CLINIC_FACEBOOK} className="text-white/60 hover:text-[#E86A10] transition-colors text-sm">Priyo Pet on Facebook</a>
          </div>
        </div>
      </div>

      {/* Bottom Bar */}
      <div className="relative border-t border-white/10">
        <div className="container mx-auto px-4 py-6">
          <div className="flex flex-col md:flex-row justify-between items-center gap-4">
            <p className="text-white/50 text-sm">
              © {new Date().getFullYear()} Priyo Pet & Vet Care. All rights reserved.
            </p>
            <div className="flex gap-6 text-sm">
              <a href="/#contact" className="text-white/50 hover:text-[#E86A10] transition-colors duration-200">Contact Us</a>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
