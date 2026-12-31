import { MessageSquareQuote, Star } from 'lucide-react';
import Polaroid from '@/components/home/Polaroid';

const TestimonialsSection = () => {
  const testimonials = [
    {
      name: 'Sarah Ahmed',
      petName: 'Fluffy (Persian Cat)',
      image:
        'https://images.unsplash.com/photo-1604242251651-546f5f05ccb7?q=80&w=687&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=M3wxMjA3fDB8MHxwaG90by1wYWdlfHx8fGVufDB8fHx8fA%3D%3D',
      rating: 5,
      text: "Dr. Khatun saved Fluffy's life during an emergency surgery. The care and compassion shown by the entire team was extraordinary. I can't thank them enough!",
      location: 'Khulna Sadar',
    },

    {
      name: 'Abdul Karim',
      petName: 'Bella (Golden Retriever)',
      image:
        'https://images.unsplash.com/photo-1633722715463-d30f4f325e24?q=80&w=687&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=M3wxMjA3fDB8MHxwaG90by1wYWdlfHx8fGVufDB8fHx8fA%3D%3D',
      rating: 5,
      text: 'The dental care service for Bella was excellent. Dr. Rahman explained the procedure thoroughly and the results exceeded our expectations.',
      location: 'Khalishpur',
    },
    {
      name: 'Fatima Khan',
      petName: 'Whiskers (Tabby Cat)',
      image:
        'https://images.unsplash.com/photo-1675504661658-33940d979a6a?w=600&auto=format&fit=crop&q=60&ixlib=rb-4.1.0&ixid=M3wxMjA3fDB8MHxzZWFyY2h8M3x8dGFiYnklMjBjYXR8ZW58MHx8MHx8fDA%3D',
      rating: 5,
      text: "Dr. Ahmed's expertise in handling young animals is remarkable. Whiskers received the best care during his kitten vaccination series.",
      location: 'Sonadanga',
    },
  ];

  return (
    <section id="testimonials" className="pp-sec pp-paper">
      <div className="pp-wrap">
        {/* Header */}
        <div className="pp-head" data-reveal="">
          <span className="pp-tag">
            <MessageSquareQuote />
            Testimonials
          </span>
          <h2 className="pp-title">
            What Pet Owners Say About <span className="pp-hl">Our Care</span>
          </h2>
          <p className="pp-lead">
            Don't just take our word for it. Here's what pet parents across
            Khulna have to say about their experience with Priyo Pet & Vet Care.
          </p>
        </div>

        {/* Testimonials board */}
        <div className="pp-board pp-board--3">
          {testimonials.map((testimonial, index) => (
            <Polaroid key={index} src={testimonial.image} alt={testimonial.petName}>
              <div className="pp-stars">
                {[...Array(testimonial.rating)].map((_, i) => (
                  <Star key={i} fill="currentColor" />
                ))}
              </div>

              <p className="pp-quote">"{testimonial.text}"</p>

              <div className="pp-byline">
                <h4>{testimonial.name}</h4>
                <p>Pet Parent of {testimonial.petName}</p>
                <p>{testimonial.location}</p>
              </div>
            </Polaroid>
          ))}
        </div>

        {/* Statistics */}
        <div className="pp-panel" data-reveal="">
          <div>
            <b>98%</b>
            <span>Client Satisfaction Rate</span>
          </div>
          <div>
            <b>4.9/5</b>
            <span>Average Rating</span>
          </div>
          <div>
            <b>1000+</b>
            <span>Happy Pet Families</span>
          </div>
        </div>
      </div>
    </section>
  );
};

export default TestimonialsSection;
