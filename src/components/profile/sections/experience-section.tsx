"use client";

import { Button } from "@/components/ui/button";
import { EXPERIENCE_TYPES } from "@/lib/entries";
import { EntriesEditor } from "../entries-editor";
import type { SectionFormProps } from "../use-section-form";

/**
 * Experience has no single Save button: each entry is saved the moment it is
 * added or edited. The footer button only moves the student along.
 */
export function ExperienceSection({ onDirtyChange, onSaved, onCancel }: SectionFormProps) {
  return (
    <div>
      <p className="mb-6 text-[13px] leading-5 text-slate-500">
        Add what you have; it&apos;s fine to leave categories empty. Each entry saves as soon as you
        add it, and nothing here is ever embellished on your behalf.
      </p>

      <EntriesEditor types={EXPERIENCE_TYPES} onEditingChange={onDirtyChange} />

      <div className="mt-6 flex items-center justify-end gap-2 border-t border-slate-200 pt-5">
        {onCancel ? (
          <Button type="button" onClick={onCancel}>
            Done
          </Button>
        ) : (
          <Button type="button" onClick={() => onSaved?.()}>
            Continue
          </Button>
        )}
      </div>
    </div>
  );
}
