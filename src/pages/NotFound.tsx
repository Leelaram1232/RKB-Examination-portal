import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/layout/Panel';

const NotFound = () => (
  <Panel title="Page not found" intro="This address does not exist on this website.">
    <Button asChild><Link to="/">All exams</Link></Button>
  </Panel>
);

export default NotFound;
