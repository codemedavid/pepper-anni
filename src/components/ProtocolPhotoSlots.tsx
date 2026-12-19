import { ImagePlus, Trash2 } from 'lucide-react';
import { emptyPhotoSlot, hasPhoto, type PhotoSlot } from '../lib/protocolPhotos';

const makePreview = (file: File): string | null =>
    typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null;

const releasePreview = (slot: PhotoSlot): void => {
    if (slot.preview && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(slot.preview);
};

type Props = {
    slots: PhotoSlot[];
    onChange: (slots: PhotoSlot[]) => void;
    isDisabled?: boolean;
};

/** Two photo pickers (photo 1 required, photo 2 optional) for an image protocol. */
export default function ProtocolPhotoSlots({ slots, onChange, isDisabled = false }: Props) {
    const replaceSlot = (index: number, next: PhotoSlot) => {
        releasePreview(slots[index]);
        onChange(slots.map((slot, i) => (i === index ? next : slot)));
    };

    const handleSelect = (index: number) => (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        // Reset so choosing the same file again still fires onChange.
        e.target.value = '';
        if (!file) return;
        replaceSlot(index, { ...slots[index], file, preview: makePreview(file) });
    };

    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {slots.map((slot, index) => {
                const label = `Photo ${index + 1}`;
                const inputId = `protocol-photo-${index + 1}`;
                const src = slot.preview || slot.url;

                return (
                    // Fixed-length slot list that never reorders, so the id is a stable key.
                    <div key={inputId}>
                        <p className="block text-sm font-medium text-gray-700 mb-2">
                            {label}
                            <span className="font-normal text-gray-400">{index === 0 ? ' (required)' : ' (optional)'}</span>
                        </p>
                        <input
                            id={inputId}
                            type="file"
                            accept="image/*"
                            aria-label={`Upload ${label.toLowerCase()}`}
                            onChange={handleSelect(index)}
                            disabled={isDisabled}
                            className="sr-only"
                        />
                        <label
                            htmlFor={inputId}
                            className="flex min-h-[11rem] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-gray-300 p-4 text-center cursor-pointer transition-all hover:border-gray-400 hover:bg-gray-50 focus-within:ring-2 focus-within:ring-gray-900"
                        >
                            {hasPhoto(slot) ? (
                                <>
                                    {src ? (
                                        <img src={src} alt={`${label} preview`} className="max-h-40 rounded-lg object-contain" />
                                    ) : (
                                        <span className="text-sm font-medium text-gray-900">{slot.file?.name ?? 'Photo saved'}</span>
                                    )}
                                    <span className="text-xs text-gray-500">Click to change {label.toLowerCase()}</span>
                                </>
                            ) : (
                                <>
                                    <ImagePlus className="w-8 h-8 text-gray-400" aria-hidden="true" />
                                    <span className="text-sm text-gray-600">Click to upload {label.toLowerCase()}</span>
                                    <span className="text-xs text-gray-400">JPG, PNG, WebP, HEIC</span>
                                </>
                            )}
                        </label>
                        {hasPhoto(slot) && (
                            <button
                                type="button"
                                onClick={() => replaceSlot(index, emptyPhotoSlot())}
                                disabled={isDisabled}
                                className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700"
                            >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                Remove {label.toLowerCase()}
                            </button>
                        )}
                    </div>
                );
            })}
        </div>
    );
}
