import CartContent from '@/components/shop/CartContent';
import {useAccountLocale} from './AccountLocale';

function AccountCart() {
  const {locale}=useAccountLocale();
  return <CartContent locale={locale}/>;
}

export default AccountCart;
