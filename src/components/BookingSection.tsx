import { Button } from '@/components/ui/button';
import { CalendarCheck, Clock, Phone, MapPin, Stethoscope } from 'lucide-react';
import { SERVICE_HOURS } from '@/config/serviceHours';
import { CLINIC_PHONE, CLINIC_TEL } from '@/config/clinicContact';
import { publicClinicPhone,usePublicBusiness } from '@/lib/publicMedia';
import {useCommerceLocale} from '@/pages/account/AccountLocale';

const BookingSection = () => {
  const profile=usePublicBusiness().data;
  const {locale}=useCommerceLocale();
  const phone=publicClinicPhone(profile?.phone);
  const tel=phone?.href??CLINIC_TEL;
  const number=phone?.number??CLINIC_PHONE;
  const hours=locale==='bn-BD'?(profile?.hoursBn||profile?.hoursEn):(profile?.hoursEn||profile?.hoursBn);
  const mapQuery=profile?.address||'House 105/A, Road 02, Nirjon Residential Area, Nirala, Khulna, Bangladesh';
  return (
    <section id="contact" className="relative bg-white py-24 overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -right-24 w-[26rem] h-[26rem] rounded-full bg-[#E86A10]/[0.06] blur-3xl"
      />

      <div className="relative container mx-auto px-4">
        <div className="grid lg:grid-cols-2 gap-14">
          {/* Visit information */}
          <div className="animate-fade-up">
            <span className="inline-flex items-center gap-1.5 bg-[#EFFDF0] border border-[#1a3d1a]/10 rounded-full px-4 py-1.5 text-xs font-semibold text-[#1a3d1a] mb-6">
              <CalendarCheck className="w-3.5 h-3.5 text-[#E86A10]" />
              Book a Visit
            </span>
            <h2 className="font-serif-display text-[#1a3d1a] tracking-tight leading-[1.12] text-[clamp(28px,4vw,48px)] mb-5">
              Book an <span className="text-[#E86A10]">Appointment</span>
            </h2>
            <p className="text-[#1a3d1a]/60 text-base md:text-lg mb-8 leading-relaxed">
              Contact the clinic to arrange a visit for your pet. Our team will provide the
              best care with compassion and expertise.
            </p>

            <div className="bg-white rounded-[32px] border border-[#1a3d1a]/[0.06] shadow-[0_25px_60px_-20px_rgba(26,61,26,0.2)] p-6 md:p-8">
              <div className="space-y-4">
                <h3 className="font-serif-display text-xl text-[#1a3d1a]">Request a clinic visit by phone</h3>
                <p className="text-[#1a3d1a]/70">Call during the listed service hours to ask about availability and arrange a visit.</p>
                <Button asChild className="w-full bg-[#E86A10] hover:bg-[#d45e0d] text-white py-6 rounded-full text-base font-semibold shadow-lg">
                  <a href={tel}><Phone className="w-5 h-5 mr-2" /> Call {number}</a>
                </Button>
              </div>
            </div>
          </div>

          {/* Contact Info */}
          <div className="animate-fade-up delay-200 space-y-8">
            <div>
              <h3 className="font-serif-display text-2xl text-[#1a3d1a] mb-6">
                Contact Information
              </h3>

              <div className="space-y-5">
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 rounded-full bg-[#EFFDF0] flex items-center justify-center flex-shrink-0 shadow-sm">
                    <Phone className="w-5 h-5 text-[#1a3d1a]" />
                  </div>
                  <div>
                    <h4 className="font-semibold text-[#1a3d1a] mb-1">Phone</h4>
                    <a href={tel} className="text-[#1a3d1a]/60">{number}</a>
                  </div>
                </div>

                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 rounded-full bg-[#EFFDF0] flex items-center justify-center flex-shrink-0 shadow-sm">
                    <MapPin className="w-5 h-5 text-[#1a3d1a]" />
                  </div>
                  <div>
                    <h4 className="font-semibold text-[#1a3d1a] mb-1">Location</h4>
                    <p className="text-[#1a3d1a]/60">
                      {mapQuery}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 rounded-full bg-[#EFFDF0] flex items-center justify-center flex-shrink-0 shadow-sm">
                    <Clock className="w-5 h-5 text-[#1a3d1a]" />
                  </div>
                  <div>
                    <h4 className="font-semibold text-[#1a3d1a] mb-1">Operating Hours</h4>
                    <div className="text-[#1a3d1a]/60 space-y-1 leading-relaxed">
                      {hours?<p className="whitespace-pre-line">{hours}</p>:SERVICE_HOURS.map(({ day, hours, closed }) => (
                        <p key={day} className={closed ? 'text-[#E86A10] font-semibold' : undefined}>
                          <span className={closed ? undefined : 'font-medium text-[#1a3d1a]/80'}>{day}:</span>{' '}
                          <span className="inline-block">{hours}</span>
                        </p>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Emergency Notice */}
            <div className="bg-[#E86A10] rounded-[28px] shadow-[0_25px_60px_-15px_rgba(232,106,16,0.4)] p-7 text-white text-center">
              <div className="w-11 h-11 rounded-full bg-white/15 flex items-center justify-center mx-auto mb-3">
                <Stethoscope className="w-5 h-5 text-white" />
              </div>
              <h4 className="font-serif-display text-lg mb-2">Emergency Services</h4>
              <p className="mb-3 text-white/90 text-sm">
                For urgent pet emergencies, call us immediately at:
              </p>
              <a href={tel} className="text-2xl font-bold">{number}</a>
              <div className="text-sm mt-3 text-white/80 space-y-0.5 leading-relaxed">
                {hours?<p className="whitespace-pre-line">{hours}</p>:SERVICE_HOURS.map(({ day, hours }) => (
                  <p key={day}>
                    <span className="font-semibold text-white">{day}:</span>{' '}
                    <span className="inline-block">{hours}</span>
                  </p>
                ))}
              </div>
            </div>

            {/* Map */}
            <div className="rounded-[28px] overflow-hidden shadow-[0_20px_50px_-15px_rgba(26,61,26,0.2)] border border-[#1a3d1a]/[0.06]">
              <div className="h-64">
                <iframe
                  title="Priyo Pet & Vet Care location"
                  src={'https://www.google.com/maps?q='+encodeURIComponent(mapQuery)+'&output=embed'}
                  width="100%"
                  height="100%"
                  allowFullScreen
                  loading="lazy"
                  className="border-0 w-full h-full"
                ></iframe>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default BookingSection;
