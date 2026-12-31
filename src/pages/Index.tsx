import { useRef } from 'react';
import { ArrowUp } from 'lucide-react';
import Header from '@/components/Header';
import HeroSection from '@/components/HeroSection';
import AboutSection from '@/components/AboutSection';
import {postgresWorkspace} from '@/lib/api/publicClient';
import ClinicVisits from '@/components/ClinicVisits';
import TestimonialsSection from '@/components/TestimonialsSection';
import BookingSection from '@/components/BookingSection';
import Footer from '@/components/Footer';
import DoctorCards from '@/components/DoctorCards';
import FeaturedProducts from '@/components/FeaturedProducts';
import { useScrollToHash } from '@/hooks/useScrollToHash';
import { useHomeMotion } from '@/components/home/useHomeMotion';
import '@/components/home/home.css';

const Index = () => {
  const page = useRef<HTMLDivElement>(null);
  useScrollToHash();
  useHomeMotion(page);

  return (
    <div ref={page} className="pp-home min-h-screen">
      <Header />
      <HeroSection />
      <AboutSection />
      {postgresWorkspace?<ClinicVisits/>:<DoctorCards />}
      <FeaturedProducts />
      <TestimonialsSection />
      <BookingSection />
      <Footer />
      <button
        type="button"
        className="pp-totop"
        aria-label="Back to top"
        onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
      >
        <ArrowUp className="w-5 h-5" />
      </button>
    </div>
  );
};

export default Index;
