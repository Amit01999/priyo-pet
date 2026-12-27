import Header from '@/components/Header';
import Footer from '@/components/Footer';
import CartContent from '@/components/shop/CartContent';
import {CommerceLanguage,useCommerceLocale} from '@/pages/account/AccountLocale';

const Cart = () => {
  const {locale,changeLocale}=useCommerceLocale();
  return (
    <div lang={locale} className="min-h-screen bg-[#EFFDF0] font-hero-inter">
      <Header />

      <section className="pt-28 pb-16 px-4">
        <div className="container mx-auto max-w-4xl">
          <div className="mb-4 flex justify-end"><CommerceLanguage locale={locale} changeLocale={changeLocale}/></div>
          <CartContent locale={locale}/>
        </div>
      </section>

      <Footer />
    </div>
  );
};

export default Cart;
