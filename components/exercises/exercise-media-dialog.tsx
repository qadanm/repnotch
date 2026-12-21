'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ExternalLink, Wrench } from 'lucide-react';
import type { EquipmentType } from '@/lib/prisma-client';
import { equipmentTypeMessageKeys } from '@/i18n/enum-keys';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';

interface Props {
  exerciseName: string;
  displayName: string;
  equipmentType: EquipmentType;
  compact?: boolean;
}

// Technique viewer. Repnotch ships no shared exercise photos (see
// lib/exercise-media.ts), so the viewer shows a neutral equipment glyph with
// practical setup notes and an optional link to search Wikimedia Commons in a
// new tab. Personal machine photos stay device-local on Machine Day.
export function ExerciseMediaDialog({
  exerciseName,
  displayName,
  equipmentType,
  compact = false,
}: Props) {
  const t = useTranslations('exercises.media');
  const exerciseT = useTranslations('exercises');
  const [open, setOpen] = useState(false);

  const equipmentLabel = exerciseT(`equipmentTypes.${equipmentTypeMessageKeys[equipmentType]}`);
  const commonsUrl = `https://commons.wikimedia.org/w/index.php?search=${encodeURIComponent(
    `${exerciseName} ${equipmentLabel}`,
  )}&title=Special:MediaSearch&type=image`;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {compact ? (
          // One fixed 64px slot for every catalog card: a neutral equipment
          // glyph, never an unrelated or broken image.
          <Button
            type="button"
            variant="outline"
            className="flex size-16 min-h-tap min-w-tap shrink-0 items-center justify-center p-0"
            aria-label={t('open', { name: displayName })}
            title={t('button')}
          >
            <Wrench className="size-5 text-muted-foreground" aria-hidden="true" />
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-tap self-start"
            aria-label={t('open', { name: displayName })}
          >
            <Wrench className="size-4" aria-hidden="true" />
            <span className="ml-2">{t('button')}</span>
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{displayName}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-secondary/50 p-6 text-center">
            <span
              aria-hidden="true"
              className="flex size-16 items-center justify-center rounded-xl border border-border bg-card"
            >
              <Wrench className="size-7" />
            </span>
            <p className="font-display text-lg font-bold">{equipmentLabel}</p>
            <p className="text-sm text-muted-foreground">{t('missing')}</p>
          </div>

          <div className="border-t border-border pt-4 text-sm">
            <h3 className="flex items-center gap-2 font-display text-base font-bold">
              <Wrench className="size-4" aria-hidden="true" />
              <span>{t('setupTitle')}</span>
            </h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
              <li>{t('tipSetUp')}</li>
              <li>{t('tipLoad')}</li>
              <li>{t('tipStop')}</li>
            </ul>
          </div>

          <div className="border-t border-border pt-4 text-sm">
            <p className="font-medium">{t('equipment')}</p>
            <p className="mt-1 text-muted-foreground">
              {t('equipmentDescription', { equipment: equipmentLabel })}
            </p>
          </div>

          <div className="space-y-2 border-t border-border pt-4 text-xs text-muted-foreground">
            <p>{t('disclaimer')}</p>
            <a
              href={commonsUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center gap-1 underline underline-offset-2 hover:text-foreground"
            >
              {t('searchCommons')}
              <ExternalLink className="size-3" aria-hidden="true" />
            </a>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
