import { Link } from 'react-router-dom';
import { CENTRE } from '@/lib/centre';

const link = 'hover:text-foreground hover:underline';

export const Footer = () => (
  <footer className="no-print mt-auto border-t bg-card text-sm text-muted-foreground">
    <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr]">
      <address className="not-italic leading-relaxed">
        <p className="mb-1 font-semibold text-foreground">{CENTRE.name}</p>
        {CENTRE.address.map((line) => <p key={line}>{line}</p>)}
        <p className="mt-3">Phone: <a className={link} href={`tel:+91${CENTRE.phone}`}>{CENTRE.phone}</a></p>
        <p>Email: <a className={link} href={`mailto:${CENTRE.email}`}>{CENTRE.email}</a></p>
      </address>
      <ul className="space-y-2">
        <li><Link to="/" className={link}>Exams</Link></li>
        <li><Link to="/results" className={link}>Results</Link></li>
      </ul>
      <ul className="space-y-2">
        <li><Link to="/terms" className={link}>Terms and conditions</Link></li>
        <li><Link to="/refund-policy" className={link}>Cancellation and refunds</Link></li>
        <li><Link to="/admin/login" className={link}>Staff login</Link></li>
      </ul>
    </div>
    <p className="mx-auto max-w-6xl border-t px-4 py-4 text-xs">© {new Date().getFullYear()} {CENTRE.name}</p>
  </footer>
);
