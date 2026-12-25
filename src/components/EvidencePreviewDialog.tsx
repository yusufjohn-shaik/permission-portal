import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, ExternalLink, Eye, FileText } from 'lucide-react';
import { getEvidenceSignedUrl } from '@/lib/api';
import { formatBytes } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Alert, Spinner } from '@/components/ui/misc';

export function EvidencePreviewDialog({
  evidenceId,
  filename,
  mimeType,
  sizeBytes,
}: {
  evidenceId: string;
  filename: string | null;
  mimeType: string;
  sizeBytes?: number | string;
}) {
  const [open, setOpen] = useState(false);
  const urlQuery = useQuery({
    queryKey: ['evidence-url', evidenceId],
    queryFn: () => getEvidenceSignedUrl(evidenceId),
    enabled: open,
    staleTime: 0,
    gcTime: 0,
    retry: 1,
  });

  const url = urlQuery.data?.url;
  const isImage = mimeType.startsWith('image/');
  const isPdf = mimeType === 'application/pdf';
  const expiresIn = urlQuery.data?.expires_in ?? 120;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          <Eye /> View
        </Button>
      </DialogTrigger>
      <DialogContent size="xl">
        <DialogHeader>
          <DialogTitle className="truncate pr-6">{filename ?? 'Supporting document'}</DialogTitle>
          <DialogDescription>
            {mimeType} · {formatBytes(sizeBytes)} · private signed link expires in about {Math.round(expiresIn / 60) || 1} minute
            {expiresIn >= 120 ? 's' : ''}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="min-h-[40vh] bg-slate-100/70">
          {urlQuery.isLoading ? (
            <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 text-sm text-slate-500">
              <Spinner />
              Creating a secure, short-lived link…
            </div>
          ) : urlQuery.isError ? (
            <div className="p-4">
              <Alert tone="error" title="Could not open this document">
                {(urlQuery.error as Error).message}
              </Alert>
            </div>
          ) : url ? (
            isImage ? (
              <div className="flex min-h-[40vh] items-center justify-center p-2">
                <img src={url} alt={filename ?? 'Evidence document'} className="max-h-[65vh] max-w-full rounded-lg bg-white object-contain shadow" />
              </div>
            ) : isPdf ? (
              <iframe title={filename ?? 'Evidence PDF'} src={url} className="h-[65vh] w-full rounded-lg border border-slate-200 bg-white" />
            ) : (
              <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 p-6 text-center text-sm text-slate-600">
                <FileText className="size-10 text-slate-400" />
                <p>This file type cannot be previewed in the browser. Open it in a new tab to view it.</p>
              </div>
            )
          ) : null}
        </DialogBody>
        <DialogFooter>
          {url ? (
            <>
              <Button asChild variant="outline" size="sm">
                <a href={url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink /> Open in new tab
                </a>
              </Button>
              <Button asChild size="sm">
                <a href={url} target="_blank" rel="noopener noreferrer" download={filename ?? undefined}>
                  <Download /> Download
                </a>
              </Button>
            </>
          ) : (
            <Button variant="outline" size="sm" onClick={() => void urlQuery.refetch()} disabled={urlQuery.isFetching}>
              Retry
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
