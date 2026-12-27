import { Button } from '@/components/ui/button';

type Props = { page: number; pages: number; onPage: (page: number) => void; bengali?: boolean };

export default function ListPager({ page, pages, onPage, bengali }: Props) {
  if (pages < 2 && page === 1) return null;
  return (
    <nav aria-label={bengali ? 'পৃষ্ঠা পরিবর্তন' : 'Pagination'} className="mt-4 flex items-center justify-center gap-3">
      <Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        {bengali ? 'আগের পৃষ্ঠা' : 'Previous'}
      </Button>
      <span className="text-sm text-[#1a3d1a]/70" aria-live="polite">{page.toLocaleString(bengali?'bn-BD':'en-BD')} / {Math.max(1, pages).toLocaleString(bengali?'bn-BD':'en-BD')}</span>
      <Button type="button" size="sm" variant="outline" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        {bengali ? 'পরের পৃষ্ঠা' : 'Next'}
      </Button>
    </nav>
  );
}
