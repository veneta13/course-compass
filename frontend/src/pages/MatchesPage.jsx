import {useState} from 'react';
import {Plus} from 'lucide-react';
import {api, profileKey} from '../api/client';
import {useAsync} from '../lib/useAsync';
import {useAppState} from '../state/AppState';
import {BackLink, ErrorBox, Loading} from '../components/ui';
import {Link} from '../lib/router';
import RecommendationCard from '../components/RecommendationCard';
import {coursesClash} from '../lib/schedule';
import {plural, shortCourseName} from '../lib/format';

const MIN_MATCH = 55;
const MAX_SHOWN = 8;
const NO_DATA = 99;

const VIEWS = [
    {key: 'match', label: 'Best match', apply: (results) => results},
    {
        key: 'workload',
        label: 'Lowest workload',
        apply: (results) => [...results].sort((a, b) => (a.course.workload_hours_per_week ?? NO_DATA) - (b.course.workload_hours_per_week ?? NO_DATA)),
    },
    {
        key: 'rating',
        label: 'Best rated',
        apply: (results) => [...results].sort((a, b) => (b.course.rating.average ?? 0) - (a.course.rating.average ?? 0)),
    },
    {key: 'project', label: 'Project-based only', apply: (results) => results.filter((r) => r.course.exam_style === 'project')},
];

export default function MatchesPage() {
    const {profile} = useAppState();
    const [viewKey, setViewKey] = useState('match');
    const {data, error, loading, reload} = useAsync(() => api.getRecommendations(profile), [profileKey(profile)]);

    if (loading && !data) return <Loading label="Matching courses to your profile…"/>;
    if (error?.status === 501) return <RecommenderComingSoon/>;
    if (error) return <ErrorBox error={error} onRetry={reload}/>;

    const view = VIEWS.find((v) => v.key === viewKey);
    const visible = view.apply(data.results.filter((r) => r.match >= MIN_MATCH)).slice(0, MAX_SHOWN);
    const combination = data.combination;
    const combinationCourses = combination.course_ids.map((id) => data.results.find((r) => r.course.course_id === id).course);

    // A course outside the suggested combination that clashes with one inside it.
    const combinationClashFor = (course) => {
        if (combination.course_ids.includes(course.course_id)) return null;
        const clash = combinationCourses.find((c) => coursesClash(c, course));
        return clash ? `${shortCourseName(clash.course_name)} lecture` : null;
    };

    return (
        <div>
            <BackLink to="/">Edit your profile</BackLink>
            <h1 className="page-title mt-2">
                {visible.length} {plural(visible.length, 'course')} worth your time this semester
            </h1>
            <p className="lead mt-2">
                {data.summary} Out of {data.total_offered} courses offered this semester, {data.passed_constraints} passed
                your constraints.
            </p>

            {combination.course_ids.length > 0 && <CombinationBanner combination={combination}/>}

            <div className="flex items-center gap-2 mt-6 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0">
                <span className="text-xs text-slate-500 mr-1 shrink-0">Show</span>
                {VIEWS.map((v) => (
                    <button
                        key={v.key}
                        type="button"
                        onClick={() => setViewKey(v.key)}
                        data-active={viewKey === v.key || undefined}
                        className="chip shrink-0"
                    >
                        {v.label}
                    </button>
                ))}
            </div>

            <div className="space-y-4 sm:space-y-5 mt-4">
                {visible.length === 0 && (
                    <p className="text-sm text-slate-500 py-10 text-center">
                        No courses match this filter. Try another view or relax your constraints.
                    </p>
                )}
                {visible.map((result, i) => (
                    <RecommendationCard
                        key={result.course.course_id}
                        rank={i + 1}
                        result={result}
                        clashWith={combinationClashFor(result.course)}
                    />
                ))}
            </div>
        </div>
    );
}

function CombinationBanner({combination}) {
    const {plan, addToPlan} = useAppState();
    const allInPlan = combination.course_ids.every((id) => plan.includes(id));
    return (
        <section className="card-dark mt-6 flex flex-col lg:flex-row lg:items-center gap-5 justify-between">
            <div className="min-w-0">
                <div className="caps-label">Suggested combination</div>
                <div className="text-base sm:text-lg font-bold mt-1">
                    {combination.title} · {combination.ects} ECTS
                </div>
                <p className="text-xs text-slate-300 mt-1.5 leading-relaxed max-w-2xl">{combination.note}</p>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-8 shrink-0">
                <div className="flex gap-8">
                    <div>
                        <div className="text-2xl font-extrabold">~{combination.hours_per_week} h</div>
                        <div className="text-2xs text-slate-400">expected per week</div>
                    </div>
                    <div>
                        <div className="text-2xl font-extrabold">{combination.clashes}</div>
                        <div className="text-2xs text-slate-400">timetable clashes</div>
                    </div>
                </div>
                <button
                    type="button"
                    disabled={allInPlan}
                    onClick={() => addToPlan(combination.course_ids)}
                    className="btn-sm btn-secondary"
                >
                    <Plus className="size-3.5"/>
                    {allInPlan ? 'In your plan' : 'Add all to plan'}
                </button>
            </div>
        </section>
    );
}

function RecommenderComingSoon() {
    return (
        <div>
            <BackLink to="/">Edit your profile</BackLink>
            <section className="card mt-4 text-center">
                <h1 className="text-xl font-bold text-slate-900">Personal recommendations are coming soon</h1>
                <p className="text-sm text-slate-500 mt-2 max-w-md mx-auto">
                    The recommender isn't connected to the server yet. Your profile is saved, and you can already
                    browse this semester's courses with their exam statistics.
                </p>
                <Link
                    to="/courses"
                    className="btn btn-primary mt-5"
                >
                    Browse the catalog
                </Link>
            </section>
        </div>
    );
}
