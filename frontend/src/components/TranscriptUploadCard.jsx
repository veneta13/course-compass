import {useState} from 'react';
import {useAppState} from '../state/AppState';
import {useFileDrop} from '../lib/useFileDrop';
import {DropZone, Section} from './ui';

const MAX_BYTES = 10 * 1024 * 1024;

const STATUS_LABELS = {
    processing: 'Processing…',
    processed: 'Processed',
    error: 'Failed',
};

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
        <Section title="Your documents">
            <div className="stack">
                <DropZone
                    {...fileDrop}
                    accept=".pdf,application/pdf"
                    multiple
                    label="Drop transcripts or your CV here"
                    hint="PDF, up to 10 MB"
                />

                {rejectedNames.length > 0 && (
                    <p className="error-text">
                        Skipped {rejectedNames.join(', ')}: only PDF files up to 10 MB are supported.
                    </p>
                )}

                {profile.files.length > 0 && (
                    <ul className="rows">
                        {profile.files.map((file) => <UploadedFile key={file.id} file={file}/>)}
                    </ul>
                )}
            </div>
        </Section>
    );
}

function UploadedFile({file}) {
    const {removeDocument} = useAppState();
    const processing = file.status === 'processing';
    return (
        <li className="row file-row">
            <span className="file-row__name">{file.name}</span>
            <span className="row__meta file-row__meta">{processing ? 'Reading document…' : file.description}</span>
            <span className="row__end">
                <strong data-status={file.status} className="file-row__status">{STATUS_LABELS[file.status]}</strong>
                <button
                    type="button"
                    onClick={() => removeDocument(file.id)}
                    disabled={processing}
                    className="link link--small"
                    title="Remove the file and the data read from it"
                >
                    Remove
                </button>
            </span>
        </li>
    );
}
