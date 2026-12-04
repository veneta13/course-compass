import {useState} from 'react';
import {AlertTriangle, Check, CircleDashed, Minus, Plus, X} from 'lucide-react';
import {api, profileKey} from '../api/client';
import {useAsync} from '../lib/useAsync';
import {hasRecommendationInputs, useAppState} from '../state/AppState';
import {ectsLabel, formatDate, formatSemester, plural, shortCourseName, sumOf, workloadLabel} from '../lib/format';
import {courseClashesWithSlot, coursesClash, formatSchedule} from '../lib/schedule';
import {CURRENT_SEMESTER, DEGREE} from '../config';
import {Link} from '../lib/router';
import {BackLink, CautionItem, CourseTags, ErrorBox, Loading, MatchBadge, Stars, Tag} from '../components/ui';
import {GradeDistributionChart} from '../components/charts';
import {GradeDistributionForm, ReviewForm} from '../components/ContributeForms';

const PREREQUISITE_ICONS = {
    met: {Icon: Check, className: 'text-emerald-600'},
    weak: {Icon: AlertTriangle, className: 'text-amber-600'},
    recommended: {Icon: AlertTriangle, className: 'text-amber-600'},
    missing: {Icon: X, className: 'text-rose-600'},
    unknown: {Icon: CircleDashed, className: 'text-slate-400'},
};

const REVIEWS_PREVIEW_COUNT = 3;

export default function CourseDetailPage({courseId}) {
    const {profile} = useAppState();
    const {data: course, error, loading, reload} = useAsync(() => api.getCourse(courseId), [courseId]);
    const hasProfile = hasRecommendationInputs(profile);
    const {data: result} = useAsync(
        () => (hasProfile ? api.getCourseMatch(courseId, profile) : Promise.resolve(null)),
        [courseId, hasProfile, profileKey(profile)],
    );
    // Needed for "Fits your semester": the other courses in the plan.
    const {data: allCourses} = useAsync(() => api.listCourses(), []);

    if (loading && !course) return <Loading/>;
    if (error) return <ErrorBox error={error} onRetry={reload}/>;

    const cautions = result?.cautions || [];
    // Without a profile we can only list the prerequisites, not check them.
    const prerequisites = result?.prerequisites || course.prerequisites.map((p) => ({
        name: p.name,
        status: 'unknown',
        detail: p.recommended_only ? 'Recommended' : 'Expected',
    }));

    return (
        <div className="pb-20 lg:pb-0">
            <BackLink to={hasProfile ? '/matches' : '/courses'}>
                {hasProfile ? 'Back to recommendations' : 'Back to catalog'}
            </BackLink>

            <div className="flex flex-wrap gap-1.5 mt-4">
                <CourseTags course={course}/>
                <Tag tone="blue">Offered in {CURRENT_SEMESTER.short.toLowerCase()}</Tag>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mt-3">
                <h1 className="page-title">{course.course_name}</h1>
                {hasProfile && result?.match != null && <MatchBadge match={result.match} size="lg"/>}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-6 items-start">
                <div className="lg:col-span-8 space-y-6 min-w-0">
                    {hasProfile && result?.reasons.length > 0
                        ? <ReasonsCard reasons={result.reasons}/>
                        : <AboutCard description={course.module_description}/>}

                    {cautions.length > 0 && (
                        <section className="card">
                            <h2 className="section-title mb-4">What to be cautious of</h2>
                            <div className="space-y-3">
                                {cautions.map((caution) => <CautionItem key={caution.title} caution={caution} detailed/>)}
                            </div>
                        </section>
                    )}

                    <section className="card">
                        <h2 className="card-title">Grade distribution</h2>
                        <p className="text-xs text-slate-500 mt-0.5 mb-5">
                            Last {course.grade_summary.semester_count} {plural(course.grade_summary.semester_count, 'semester')} ·{' '}
                            {course.grade_summary.total_students} students
                        </p>
                        <GradeDistributionChart summary={course.grade_summary}/>
                    </section>

                    <ReviewsCard course={course}/>
                    <ContributeCard courseId={course.course_id} onReviewSubmitted={reload}/>
                </div>

                <aside className="lg:col-span-4 space-y-6 min-w-0">
                    <SemesterFitCard course={course} allCourses={allCourses || []}/>

                    {prerequisites.length === 0 && course.prerequisites_text && (
                        <section className="card">
                            <h2 className="card-title mb-2">Recommended background</h2>
                            <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">{course.prerequisites_text}</p>
                        </section>
                    )}
                    {prerequisites.length > 0 && <PrerequisitesCard prerequisites={prerequisites}/>}

                    <FactsCard course={course}/>

                    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-2xs text-slate-500 leading-relaxed">
                        Statistics come from previous semesters and may change. Always confirm dates and requirements in
                        TUMonline before registering.
                    </div>
                </aside>
            </div>

            {/* Mobile: keep the main action within reach. */}
            <div className="lg:hidden fixed bottom-14 md:bottom-0 inset-x-0 z-20 bg-white/95 backdrop-blur border-t border-slate-200 px-4 py-3">
                <PlanButton courseId={course.course_id}/>
            </div>
        </div>
    );
}

function PlanButton({courseId}) {
    const {plan, togglePlan} = useAppState();
    const planned = plan.includes(courseId);
    return (
        <button
            type="button"
            onClick={() => togglePlan(courseId)}
            className={`btn-lg w-full ${planned ? 'btn-secondary' : 'btn-primary'}`}
        >
            {planned ? <Minus className="size-4"/> : <Plus className="size-4"/>}
            {planned ? 'Remove from my plan' : 'Add to my plan'}
        </button>
    );
}

function ReasonsCard({reasons}) {
    return (
        <section className="card">
            <h2 className="section-title mb-4">Why we recommend it</h2>
            <div className="space-y-4">
                {reasons.map((reason) => (
                    <div key={reason.title} className="border-l-[3px] border-emerald-600 pl-4">
                        <h3 className="text-sm font-semibold text-slate-900">{reason.title}</h3>
                        <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">{reason.text}</p>
                        <p className="text-2xs font-semibold text-blue-700 mt-1">Source: {reason.sources.join(' · ')}</p>
                    </div>
                ))}
            </div>
        </section>
    );
}

function AboutCard({description}) {
    const {profile} = useAppState();
    return (
        <section className="card">
            <h2 className="section-title mb-4">
                {hasRecommendationInputs(profile) ? 'Why we recommend it' : 'About this course'}
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-line">
                {description || 'TUMonline has no description for this course yet.'}
            </p>
            <p className="text-xs text-slate-500 mt-4">
                <Link to="/" className="link underline">Tell us about your interests</Link> to see how
                well this course fits you.
            </p>
        </section>
    );
}

function ReviewsCard({course}) {
    const {rating, reviews, review_summary: summary} = course;
    const [showAll, setShowAll] = useState(false);
    const shownReviews = showAll ? reviews : reviews.slice(0, REVIEWS_PREVIEW_COUNT);

    return (
        <section className="card">
            <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 mb-4">
                <h2 className="section-title">What students say</h2>
                <span className="text-xs text-slate-500 flex items-center gap-2">
                    {rating.count > 0 ? (
                        <>
                            <Stars value={rating.average ?? 0} size="size-3.5"/> {rating.average?.toFixed(1)} / 5 from{' '}
                            {rating.count} {plural(rating.count, 'rating')}
                        </>
                    ) : (
                        'No ratings yet'
                    )}
                </span>
            </div>

            {summary && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    <div>
                        <h3 className="text-xs font-semibold text-emerald-700 mb-1.5">Mentioned most as positive</h3>
                        <p className="text-sm text-slate-600 leading-relaxed">{summary.positive}</p>
                    </div>
                    <div>
                        <h3 className="text-xs font-semibold text-amber-800 mb-1.5">Mentioned most as negative</h3>
                        <p className="text-sm text-slate-600 leading-relaxed">{summary.negative}</p>
                    </div>
                </div>
            )}
            {!summary && reviews.length === 0 && (
                <p className="text-sm text-slate-500">
                    No reviews yet.{' '}
                    <button
                        type="button"
                        onClick={() => document.getElementById('contribute').scrollIntoView({behavior: 'smooth'})}
                        className="link"
                    >
                        Be the first to share your experience.
                    </button>
                </p>
            )}

            {reviews.length > 0 && (
                <div className={summary ? 'mt-6 pt-5 border-t border-slate-100' : ''}>
                    <h3 className="text-sm font-semibold text-slate-900 mb-3">Recent reviews</h3>
                    <ul className="space-y-4">
                        {shownReviews.map((review) => (
                            <li key={review.review_id} className="text-sm">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                                    {review.rating != null && <Stars value={review.rating} size="size-3.5"/>}
                                    <span>{formatSemester(review.semester)}</span>
                                    {review.workload && <span>· {workloadLabel(review.workload)} workload</span>}
                                </div>
                                <p className="text-slate-700 mt-1 leading-relaxed">{review.review_text}</p>
                            </li>
                        ))}
                    </ul>
                    {reviews.length > REVIEWS_PREVIEW_COUNT && (
                        <button
                            type="button"
                            onClick={() => setShowAll((shown) => !shown)}
                            className="mt-4 text-xs link"
                        >
                            {showAll ? 'Show fewer' : `Show all ${reviews.length} written reviews`}
                        </button>
                    )}
                </div>
            )}
            {summary && (
                <p className="text-2xs text-slate-400 mt-5 pt-4 border-t border-slate-100">
                    Opinions are paraphrased and weighted towards recent semesters. Sentiment is a summary, not an endorsement.
                </p>
            )}
        </section>
    );
}

const CONTRIBUTE_TABS = [
    {key: 'review', label: 'Leave a review'},
    {key: 'grades', label: 'Share exam results'},
];

function ContributeCard({courseId, onReviewSubmitted}) {
    const [tab, setTab] = useState('review');
    return (
        <section id="contribute" className="card">
            <h2 className="section-title">Took this course? Help the next students</h2>
            <p className="text-xs text-slate-500 mt-1 mb-4">
                Your rating, experience and exam results feed directly into the statistics above.
            </p>
            <div className="segmented mb-5 w-full sm:w-auto">
                {CONTRIBUTE_TABS.map(({key, label}) => (
                    <button
                        key={key}
                        type="button"
                        onClick={() => setTab(key)}
                        data-active={tab === key || undefined}
                        className="segment flex-1 sm:flex-none"
                    >
                        {label}
                    </button>
                ))}
            </div>
            {tab === 'review'
                ? <ReviewForm courseId={courseId} onSubmitted={onReviewSubmitted}/>
                : <GradeDistributionForm courseId={courseId}/>}
        </section>
    );
}

function describeSemesterFit({course, otherPlanned, clashNames, targetEcts}) {
    const totalEcts = sumOf(otherPlanned, 'ects') + (Number(course.ects) || 0);
    const missingEctsNote = course.ects == null ? " This course's ECTS aren't in TUMonline yet, so the total may be low." : '';

    if (otherPlanned.length === 0) {
        return `Your plan is empty. Adding it puts you at ${totalEcts} of your ${targetEcts} ECTS target.${missingEctsNote}`;
    }

    let clashPart;
    if (clashNames.length) clashPart = `it clashes with ${clashNames.map(shortCourseName).join(' and ')}`;
    else if (course.offering.schedule?.length) clashPart = 'there are no timetable clashes';
    else clashPart = "we can't check for clashes yet (no lecture times published)";

    const overTarget = totalEcts > targetEcts ? `, above your ${targetEcts} ECTS target` : '';
    const together = otherPlanned.map((c) => shortCourseName(c.course_name)).join(' and ');
    return `Together with ${together}, ${clashPart} and you land at ${totalEcts} ECTS${overTarget}.${missingEctsNote}`;
}

function SemesterFitCard({course, allCourses}) {
    const {profile, plan} = useAppState();
    const otherPlanned = allCourses.filter((c) => plan.includes(c.course_id) && c.course_id !== course.course_id);
    const clashNames = [
        ...otherPlanned.filter((c) => coursesClash(c, course)).map((c) => c.course_name),
        ...profile.commitments.filter((m) => courseClashesWithSlot(course, m)).map((m) => `your ${m.label}`),
    ];
    const fitText = describeSemesterFit({course, otherPlanned, clashNames, targetEcts: profile.targetEcts});

    return (
        <div className="card-dark">
            <h2 className="card-title">Fits your semester</h2>
            <p className="text-xs text-slate-300 mt-2 leading-relaxed">{fitText}</p>
            {clashNames.length > 0 && (
                <p className="text-xs text-amber-300 mt-2">Check the timetable on your plan before registering.</p>
            )}
            <div className="mt-4">
                <PlanButton courseId={course.course_id}/>
            </div>
        </div>
    );
}

function PrerequisitesCard({prerequisites}) {
    return (
        <section className="card">
            <h2 className="card-title mb-4">Prerequisites check</h2>
            <ul className="space-y-3.5">
                {prerequisites.map((prerequisite) => {
                    const {Icon, className} = PREREQUISITE_ICONS[prerequisite.status] || PREREQUISITE_ICONS.unknown;
                    return (
                        <li key={prerequisite.name} className="flex gap-2.5">
                            <Icon className={`size-4 mt-0.5 shrink-0 ${className}`}/>
                            <div>
                                <div className="text-sm font-semibold text-slate-900">{prerequisite.name}</div>
                                <div className="text-xs text-slate-500 leading-relaxed">{prerequisite.detail}</div>
                            </div>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

function FactsCard({course}) {
    const {offering} = course;
    const degreeGroups = course.degree_groups?.length ? `${course.degree_groups.join(', ')} (${DEGREE.degree_name})` : DEGREE.degree_name;
    const facts = [
        ['Schedule', formatSchedule(offering.schedule)],
        offering.room && ['Room', offering.room],
        offering.lecturer && ['Lecturer', offering.lecturer.replace(/; /g, ', ')],
        course.assessment_type && ['Assessment', course.assessment_type],
        course.ects != null && ['Credits', ectsLabel(course.ects)],
        course.workload && ['Workload (students say)', workloadLabel(course.workload)],
        course.team_size && ['Team size', course.team_size],
        course.applications_close && ['Applications close', formatDate(course.applications_close)],
        ['Counts towards', degreeGroups],
        ['Module', course.module_code || course.course_id],
    ].filter(Boolean);

    return (
        <section className="card">
            <h2 className="card-title mb-2">Course facts</h2>
            <dl className="divide-y divide-slate-100">
                {facts.map(([label, value]) => (
                    <div key={label} className="flex justify-between gap-4 py-2.5 text-xs">
                        <dt className="text-slate-500 shrink-0">{label}</dt>
                        <dd className="font-semibold text-slate-900 text-right">{value}</dd>
                    </div>
                ))}
            </dl>
        </section>
    );
}
