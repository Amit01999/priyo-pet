import { Button } from '@/components/ui/button';
import { Check, Heart, Star, Users } from 'lucide-react';
import { SERVICE_HOURS_SUMMARY } from '@/config/serviceHours';

const AboutSection = () => {
  const values = [
    'Expert veterinary professionals with years of experience',
    'State-of-the-art medical equipment and facilities',
    "Compassionate care tailored to each pet's unique needs",
    SERVICE_HOURS_SUMMARY,
    'Comprehensive wellness and preventive care programs',
  ];

  const stats = [
    { value: '1000+', label: 'Pets Treated', variant: 'solid' as const },
    { value: '5+', label: 'Years Experience', variant: 'light' as const },
    { value: '98%', label: 'Success Rate', variant: 'light' as const },
    { value: null, label: '5-Star Rating', variant: 'accent' as const },
  ];

  return (
    <section id="about" className="pp-sec">
      <div className="pp-wrap">
        <div className="pp-about">
          {/* Content */}
          <div className="lg:order-2" data-reveal="">
            <span className="pp-tag">
              <Heart fill="currentColor" />
              About Priyo Pet & Vet Care
            </span>

            <h2 className="pp-title">
              Where Medical Excellence Meets{' '}
              <span className="pp-hl">Genuine Compassion</span>
            </h2>

            <p className="pp-lead">
              At Priyo Pet & Vet Care, we believe every pet deserves exceptional
              medical care delivered with love and understanding. Our clinic
              combines cutting-edge veterinary technology with the warmth and
              compassion that makes us Khulna's most trusted animal healthcare
              provider.
            </p>

            <p className="pp-lead">
              Founded with a mission to bridge the gap between advanced
              veterinary medicine and heartfelt pet care, we've been serving the
              Khulna community with dedication, ensuring every furry, feathered,
              or scaled friend receives the best possible treatment.
            </p>

            {/* Values List */}
            <ul className="pp-checks">
              {values.map((value, index) => (
                <li key={index}>
                  <Check />
                  <span>{value}</span>
                </li>
              ))}
            </ul>

            <Button className="pp-btn">
              Learn More About Our Mission
            </Button>
          </div>

          {/* Shaped image composition */}
          <div className="pp-about__art lg:order-1">
            <div className="pp-shape pp-shape--dog" data-reveal="">
              <img
                src="https://images.unsplash.com/photo-1554456854-55a089fd4cb2?q=80&w=1170&auto=format&fit=crop&ixlib=rb-4.1.0"
                alt="Professional vet care"
                loading="lazy"
              />
            </div>
            <div className="pp-shape pp-shape--drop" data-reveal="">
              <img
                src="https://plus.unsplash.com/premium_photo-1700403586581-4aa6b8640492?q=80&w=687&auto=format&fit=crop&ixlib=rb-4.1.0"
                alt="Happy pets at clinic"
                loading="lazy"
              />
            </div>
            <div className="pp-shape pp-shape--arch" data-reveal="">
              <img
                src="https://images.unsplash.com/photo-1573435567032-ff5982925350?q=80&w=1074&auto=format&fit=crop&ixlib=rb-4.1.0"
                alt="Modern veterinary facility"
                loading="lazy"
              />
            </div>
            <div className="pp-shape pp-shape--cat" data-reveal="">
              <img
                src="https://images.unsplash.com/photo-1535268647677-300dbf3d78d1?w=400&h=300&fit=crop"
                alt="Cute kitten at vet clinic"
                loading="lazy"
              />
            </div>

            {/* Floating trust note */}
            <div className="pp-note">
              <Users />
              <div>
                <b>1000+</b>
                <small>Happy Pet Families</small>
              </div>
            </div>
          </div>
        </div>

        {/* Statistics */}
        <div className="pp-tiles">
          {stats.map((stat) => (
            <div
              key={stat.label}
              className={`pp-tile ${stat.variant === 'solid' ? 'pp-tile--teal' : ''}`}
              data-reveal=""
            >
              <b>
                {stat.variant === 'accent' ? (
                  <span className="pp-stars">
                    {[...Array(5)].map((_, i) => (
                      <Star key={i} fill="currentColor" />
                    ))}
                  </span>
                ) : (
                  stat.value
                )}
              </b>
              <span>{stat.label}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};

export default AboutSection;
