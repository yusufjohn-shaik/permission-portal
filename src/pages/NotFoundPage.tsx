import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/misc';

export function NotFoundPage() {
  return (
    <div className="mx-auto max-w-xl py-8">
      <EmptyState
        icon={<Compass className="size-6" />}
        title="Page not found"
        description="The page you are looking for does not exist, or the link is out of date."
        action={
          <Button asChild>
            <Link to="/">Go to my home page</Link>
          </Button>
        }
      />
    </div>
  );
}
