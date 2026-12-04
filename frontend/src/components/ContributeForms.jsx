// contribution form for review, exams
import {useEffect, useState} from 'react';
import {CheckCircle2, ImageUp, X} from 'lucide-react';
import {api} from '../api/client';
import {formatSemester, plural} from '../lib/format';
import {useFileDrop} from '../lib/useFileDrop';
import {DropZone, Field, StarIcon} from './ui';

const SEMESTERS = ['SS2026', 'WS2025', 'SS2025', 'WS2024', 'SS2024', 'WS2023'];
const DEFAULT_SEMESTER = 'WS2025';

const MIN_REVIEW_LENGTH = 20;
const EMPTY_REVIEW = {rating: 0, workload_hours: '', semester: DEFAULT_SEMESTER, review_text: ''};

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

const IDLE = {saving: false, done: false, error: null};

function useSubmission() {
    const [status, setStatus] = useState(IDLE);
    const run = async (send) => {
        setStatus({...IDLE, saving: true});
        try {
            await send();
            setStatus({...IDLE, done: true});
            return true;
        } catch (err) {
            setStatus({...IDLE, error: err.message});
            return false;
        }
    };
    return {
        ...status,
        run,
        fail: (error) => setStatus({...IDLE, error}),
        reset: () => setStatus(IDLE),
    };
}

function Success({children, onAgain}) {
    return (
        <div
            className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm flex items-start gap-2">
            <CheckCircle2 className="size-4 mt-0.5 text-emerald-600 shrink-0"/>
            <div>
                {children}
                <button type="button" onClick={onAgain}
                        className="block mt-1 text-xs font-semibold underline cursor-pointer">
                    Submit another
                </button>
            </div>
        </div>
    );
}

function SemesterSelect({value, onChange}) {
    return (
        <select value={value} onChange={(e) => onChange(e.target.value)} className="input">
            {SEMESTERS.map((code) => <option key={code} value={code}>{formatSemester(code)}</option>)}
        </select>
    );
}

function StarRatingInput({value, onChange}) {
    const [hovered, setHovered] = useState(0);
    const shown = hovered || value;
    return (
        <div className="flex gap-1" onMouseLeave={() => setHovered(0)}>
            {[1, 2, 3, 4, 5].map((stars) => (
                <button
                    key={stars}
                    type="button"
                    aria-label={`${stars} ${plural(stars, 'star')}`}
                    onMouseEnter={() => setHovered(stars)}
                    onClick={() => onChange(stars)}
                    className="p-1 cursor-pointer"
                >
                    <StarIcon filled={stars <= shown} className="size-7"/>
                </button>
            ))}
        </div>
    );
}

// upload review form
export function ReviewForm({courseId, onSubmitted}) {
    const [review, setReview] = useState(EMPTY_REVIEW);
    const submission = useSubmission();
    const update = (patch) => setReview({...review, ...patch});
    const valid = review.rating > 0 && review.review_text.trim().length >= MIN_REVIEW_LENGTH;

    const submit = async (e) => {
        e.preventDefault();
        if (!valid) return;
        const saved = await submission.run(() => api.submitReview(courseId, {
            rating: review.rating,
            workload_hours: review.workload_hours ? Number(review.workload_hours) : null,
            semester: review.semester,
            review_text: review.review_text.trim(),
        }));
        if (saved) {
            setReview(EMPTY_REVIEW);
            onSubmitted?.();
        }
    };

    if (submission.done) {
        return <Success onAgain={submission.reset}>Thanks! Your review is now part of this course's rating.</Success>;
    }

    return (
        <form onSubmit={submit} className="space-y-4">
            <div>
                <span className="field-label">Your rating</span>
                <StarRatingInput value={review.rating} onChange={(rating) => update({rating})}/>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Semester you took it">
                    <SemesterSelect value={review.semester} onChange={(semester) => update({semester})}/>
                </Field>
                <Field label="Hours per week (optional)">
                    <input
                        type="number"
                        min="0"
                        max="60"
                        value={review.workload_hours}
                        onChange={(e) => update({workload_hours: e.target.value})}
                        className="input"
                        placeholder="e.g. 10"
                    />
                </Field>
            </div>
            <div>
                <Field label="Your experience">
                    <textarea
                        rows={4}
                        value={review.review_text}
                        onChange={(e) => update({review_text: e.target.value})}
                        className="input resize-none"
                        placeholder="What was good, what was hard, and what should future students know?"
                    />
                </Field>
                <p className="text-2xs text-slate-400 mt-1">At least {MIN_REVIEW_LENGTH} characters. Reviews are
                    anonymous.</p>
            </div>
            {submission.error && <p className="error-text">{submission.error}</p>}
            <button type="submit" disabled={!valid || submission.saving} className="btn btn-primary w-full sm:w-auto">
                {submission.saving ? 'Submitting…' : 'Submit review'}
            </button>
        </form>
    );
}

// upload grade distribution form
export function GradeDistributionForm({courseId}) {
    const [file, setFile] = useState(null);
    const [previewUrl, setPreviewUrl] = useState(null);
    const [semester, setSemester] = useState(DEFAULT_SEMESTER);
    const [examType, setExamType] = useState('endterm');
    const submission = useSubmission();

    useEffect(() => {
        if (!file) return setPreviewUrl(null);
        const url = URL.createObjectURL(file);
        setPreviewUrl(url);
        return () => URL.revokeObjectURL(url);
    }, [file]);

    const pickImage = (files) => {
        const image = files?.[0];
        if (!image) return;
        if (!IMAGE_TYPES.includes(image.type)) return submission.fail('Please choose a PNG, JPG or WEBP image.');
        if (image.size > MAX_IMAGE_BYTES) return submission.fail('The image is larger than 5 MB.');
        submission.reset();
        setFile(image);
    };
    const fileDrop = useFileDrop(pickImage);

    const submit = async (e) => {
        e.preventDefault();
        if (!file) return;
        const saved = await submission.run(() => api.uploadGradeDistribution(courseId, {
            file,
            semester,
            exam_type: examType
        }));
        if (saved) setFile(null);
    };

    if (submission.done) {
        return (
            <Success onAgain={submission.reset}>
                Thanks! We received your screenshot. The results are added to the grade distribution once the numbers
                have been read and checked.
            </Success>
        );
    }

    return (
        <form onSubmit={submit} className="space-y-4">
            <p className="text-xs text-slate-500 leading-relaxed">
                Upload a screenshot of the official grade statistics published after the exam, for example from
                TUMonline. Make sure the number of students per grade is readable.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Semester">
                    <SemesterSelect value={semester} onChange={setSemester}/>
                </Field>
                <Field label="Exam">
                    <select value={examType} onChange={(e) => setExamType(e.target.value)} className="input">
                        <option value="endterm">End-term exam</option>
                        <option value="retake">Retake</option>
                    </select>
                </Field>
            </div>

            {previewUrl ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-2">
                    <img src={previewUrl} alt="Preview of the uploaded grade statistics"
                         className="max-h-72 w-full object-contain rounded-lg"/>
                    <div className="flex items-center justify-between gap-2 mt-2 px-1">
                        <span className="text-xs text-slate-600 truncate">{file.name}</span>
                        <button type="button" onClick={() => setFile(null)} className="btn-sm btn-ghost">
                            <X className="size-3.5"/> Remove
                        </button>
                    </div>
                </div>
            ) : (
                <DropZone
                    {...fileDrop}
                    accept={IMAGE_TYPES.join(',')}
                    icon={<ImageUp className="size-5"/>}
                    label="Drop a screenshot here"
                    mobileLabel="Choose a screenshot"
                    hint="PNG, JPG or WEBP, up to 5 MB"
                />
            )}

            {submission.error && <p className="error-text">{submission.error}</p>}
            <button type="submit" disabled={!file || submission.saving} className="btn btn-primary w-full sm:w-auto">
                {submission.saving ? 'Uploading…' : 'Upload results'}
            </button>
        </form>
    );
}
