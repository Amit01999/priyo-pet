import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Loader2, Store, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ProductCard from '@/components/shop/ProductCard';
import * as shopApi from '@/lib/api/shop.api';
import { postgresWorkspace } from '@/lib/api/publicClient';

const FeaturedProducts = () => {
  const { data, isLoading } = useQuery({
    queryKey: ['shop-products', 'featured'],
    queryFn: () => shopApi.listProducts({ limit: 3 }),
  });

  if (!isLoading && (!data || data.data.length === 0)) return null;

  return (
    <section id={postgresWorkspace?'featured-products':'services'} className="pp-sec">
      <div className="pp-wrap">
        <div className="pp-head" data-reveal="">
          <span className="pp-tag">
            <Store />
            Pet Accessories Shop
          </span>
          <h2 className="pp-title">
            আপনার পোষা প্রাণীর জন্য <span className="pp-hl">প্রিয় জিনিসপত্র</span>
          </h2>
          <p className="pp-lead">
            সেরা মানের নেক বেল্ট, কলার, চিরুনি সহ পোষা প্রাণীর সরঞ্জাম — ঘরে বসে অর্ডার করুন।
          </p>
        </div>

        {isLoading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-8 h-8 animate-spin" />
          </div>
        ) : (
          <div className="pp-shop__grid">
            {data!.data.map((product) => (
              <div key={product._id} data-reveal="">
                <ProductCard product={product} />
              </div>
            ))}
          </div>
        )}

        <div className="text-center mt-14" data-reveal="">
          <Button asChild size="lg" className="pp-btn">
            <Link to="/shop">
              সব পণ্য দেখুন <ArrowRight />
            </Link>
          </Button>
        </div>
      </div>
    </section>
  );
};

export default FeaturedProducts;
