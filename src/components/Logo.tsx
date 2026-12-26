import logo from '@/assets/logo.jpg';
import { cn } from '@/lib/utils';

export const Logo = ({ className }: { className?: string }) => (
  <img src={logo} alt="RKB" className={cn('h-10 w-10 shrink-0 bg-white object-contain', className)} />
);
