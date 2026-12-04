import {useState} from 'react';
import {AlertCircle, Check, FileText, Loader2, UploadCloud, X} from 'lucide-react';
import {useAppState} from '../state/AppState';
import {useFileDrop} from '../lib/useFileDrop';
import {DropZone} from './ui';

const MAX_BYTES = 10 * 1024 * 1024;

const STATUS_BADGES = {
    processing: {label: 'Processing', className: 'text-blue-700', icon: <Loader2 className="size-3.5 animate-spin"/>},
    processed: {label: 'Processed', className: 'text-emerald-700', icon: <Check className="size-3.5 stroke-[2.5]"/>},
    error: {label: 'Failed', className: 'text-rose-600', icon: <AlertCircle className="size-3.5"/>},
};

function formatFileSize(bytes) {
    if (!bytes) return 'Unknown size';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const isAcceptedFile = (file) => /\.pdf$/i.test(file.name) && file.size <= MAX_BYTES;

export default function TranscriptUploadCard() {
    const {profile, addDocument} = useAppState();
    const [rejectedNames, setRejectedNames] = useState([]);

    const uploadFiles = (fileList) => {
        const files = Array.from(fileList || []);
        setRejectedNames(files.filter((f) => !isAcceptedFile(f)).map((f) => f.name));
        files.filter(isAcceptedFile).forEach(addDocument);
    };
    const fileDrop = useFileDrop(uploadFiles);

    return (
        <section className="card">
            <h2 className="section-title">Show us what you have done</h2>
            <p className="text-sm text-slate-500 mt-0.5 mb-4">
                Optional, but it lets us see which topics and course styles worked well for you.
            </p>

            <DropZone
                {...fileDrop}
                accept=".pdf,application/pdf"
                multiple
                icon={<UploadCloud className="size-5 stroke-[2.2]"/>}
                label="Drop transcripts or your CV here"
                mobileLabel="Upload transcripts or your CV"
                hint="PDF, up to 10 MB each · TUMonline transcript exports work best"
            />

            {rejectedNames.length > 0 && (
                <p className="error-text mt-3 flex items-center gap-1.5">
                    <AlertCircle className="size-3.5 shrink-0"/>
                    Skipped {rejectedNames.join(', ')}: only PDF files up to 10 MB are supported.
                </p>
            )}

            {profile.files.length > 0 && (
                <div className="mt-4 space-y-2.5">
                    {profile.files.map((file) => <UploadedFile key={file.id} file={file}/>)}
                </div>
            )}
        </section>
    );
}

function UploadedFile({file}) {
    const {removeDocument} = useAppState();
    const processing = file.status === 'processing';
    const badge = STATUS_BADGES[file.status];
    return (
        <div
            className="flex items-center justify-between gap-3 p-3 bg-slate-50/70 border border-slate-200/80 rounded-xl">
            <div className="flex items-center gap-3 min-w-0">
                <div
                    className="size-9 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
                    <FileText className="size-5 text-slate-600"/>
                </div>
                <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">{file.name}</p>
                    <p className="text-xs text-slate-500 truncate">
                        {processing ? `${formatFileSize(file.size)} · Reading document…` : file.description}
                    </p>
                </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                {badge && (
                    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${badge.className}`}>
                        {badge.icon}
                        <span className="hidden sm:inline">{badge.label}</span>
                    </span>
                )}
                <button
                    type="button"
                    onClick={() => removeDocument(file.id)}
                    disabled={processing}
                    className="icon-btn"
                    title="Remove file and the data read from it"
                >
                    <X className="size-4"/>
                </button>
            </div>
        </div>
    );
}
