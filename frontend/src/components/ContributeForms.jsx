// contribution form for review, exams
import {useEffect, useState} from 'react';
import {api} from '../api/client';
import {plural, workloadLabel, WORKLOADS} from '../lib/format';
import {useFileDrop} from '../lib/useFileDrop';
import {DropZone, Field, StarIcon} from './ui';

const SEMESTERS = ['SS2026', 'WS2025', 'SS2025', 'WS2024', 'SS2024', 'WS2023'];
const DEFAULT_SEMESTER = 'WS2025';

const MIN_REVIEW_LENGTH = 20;
const EMPTY_REVIEW = {rating: 0, workload: '', semester: DEFAULT_SEMESTER, review_text: ''};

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
        <div className="alert alert--success" role="status">
            <span>{children}</span>
            <button type="button" onClick={onAgain} className="link link--strong">Submit another</button>
        </div>
    );
}

function SemesterSelect({value, onChange}) {
    return (
        <select value={value} onChange={(e) => onChange(e.target.value)} className="input">
            {SEMESTERS.map((code) => <option key={code} value={code}>{code}</option>)}
        </select>
    );
}

function StarRatingInput({value, onChange}) {
    const [hovered, setHovered] = useState(0);
    const shown = hovered || value;
    return (
        <div className="star-input" onMouseLeave={() => setHovered(0)}>
            {[1, 2, 3, 4, 5].map((stars) => (
                <button
                    key={stars}
                    type="button"
                    aria-label={`${stars} ${plural(stars, 'star')}`}
                    aria-pressed={value === stars}
                    onMouseEnter={() => setHovered(stars)}
                    onClick={() => onChange(stars)}
                    className="star-input__button"
                >
                    <StarIcon filled={stars <= shown}/>
                </button>
            ))}
            <span className="star-input__hint">{value ? `${value} of 5` : 'Tap a star to rate'}</span>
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
            workload: review.workload || null,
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
        <form onSubmit={submit} className="stack">
            <div>
                <span className="field__label">Your rating</span>
                <StarRatingInput value={review.rating} onChange={(rating) => update({rating})}/>
            </div>
            <div className="field-grid">
                <Field label="Semester you took it">
                    <SemesterSelect value={review.semester} onChange={(semester) => update({semester})}/>
                </Field>
                <Field label="Workload (optional)">
                    <select value={review.workload} onChange={(e) => update({workload: e.target.value})}
                            className="input">
                        <option value="">Not sure</option>
                        {WORKLOADS.map((level) => <option key={level} value={level}>{workloadLabel(level)}</option>)}
                    </select>
                </Field>
            </div>
            <div>
                <Field label="Your experience">
                    <textarea
                        rows={4}
                        value={review.review_text}
                        onChange={(e) => update({review_text: e.target.value})}
                        className="input"
                        placeholder="What was good, what was hard, and what should future students know?"
                    />
                </Field>
                <p className="hint">At least {MIN_REVIEW_LENGTH} characters. Reviews are anonymous.</p>
            </div>
            {submission.error && <p className="error-text">{submission.error}</p>}
            <div>
                <button type="submit" disabled={!valid || submission.saving} className="btn btn--primary">
                    {submission.saving ? 'Submitting…' : 'Submit review'}
                </button>
            </div>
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
        <form onSubmit={submit} className="stack">
            <p className="hint">
                Upload a screenshot of the official grade statistics published after the exam, for example from
                TUMonline. Make sure the number of students per grade is readable.
            </p>
            <div className="field-grid">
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
                <figure className="upload-preview">
                    <img src={previewUrl} alt="Preview of the uploaded grade statistics"/>
                    <figcaption className="row">
                        <span>{file.name}</span>
                        <button type="button" onClick={() => setFile(null)} className="link link--small">Remove</button>
                    </figcaption>
                </figure>
            ) : (
                <DropZone
                    {...fileDrop}
                    accept={IMAGE_TYPES.join(',')}
                    label="Drop a screenshot here"
                    hint="PNG, JPG or WEBP, up to 5 MB"
                />
            )}

            {submission.error && <p className="error-text">{submission.error}</p>}
            <div>
                <button type="submit" disabled={!file || submission.saving} className="btn btn--primary">
                    {submission.saving ? 'Uploading…' : 'Upload results'}
                </button>
            </div>
        </form>
    );
}
