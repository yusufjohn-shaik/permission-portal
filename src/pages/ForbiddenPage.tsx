import { Link } from 'react-router-dom';
import { ShieldOff } from 'lucide-react';
import { useAuth } from '@/context/auth';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/misc';

export function ForbiddenPage() {
  const auth = useAuth();
  return (
    <div className="mx-auto max-w-xl py-8">
      <EmptyState
        icon={<ShieldOff className="size-6" />}
        title="You do not have access to this area"
        description={
          auth.context?.roles?.length
            ? 'Your account does not hold a role that can open this page. If you believe this is wrong, contact a college administrator.'
            : 'Your account has no active role assigned yet. Ask a Super Admin to assign your role, then sign in again.'
        }
        action={
          <Button asChild>
            <Link to="/">Go to my home page</Link>
          </Button>
        }
      />
    </div>
  );
}
