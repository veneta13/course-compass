import {useMemo, useState} from 'react';
import {Search, SlidersHorizontal, X} from 'lucide-react';
import {api, profileKey} from '../api/client';
import {useAsync} from '../lib/useAsync';
import {hasRecommendationInputs, useAppState} from '../state/AppState';
import {Link} from '../lib/router';
import {formatGrade, formatPercent, hoursLabel} from '../lib/format';
import {formatSchedule} from '../lib/schedule';
import {CURRENT_SEMESTER, DEGREE} from '../config';
import {CourseTags, ErrorBox, Field, Loading, PlanToggleButton} from '../components/ui';

const PAGE_SIZE = 30;
const NO_DATA = 99; // sorts courses without workload data last
const DEFAULT_FILTERS = {type: 'all', language: 'all', group: 'all', maxHours: 'all', ects: 'all', sort: 'name'};

const ECTS_RANGES = {
    small: (ects) => ects <= 5,
    medium: (ects) => ects >= 6 && ects <= 8,
    large: (ects) => ects >= 9,
};

const SORTERS = {
    name: (a, b) => a.course.course_name.localeCompare(b.course.course_name),
    match: (a, b) => (b.match ?? -1) - (a.match ?? -1),
    rating: (a, b) => (b.course.rating.average ?? 0) - (a.course.rating.average ?? 0),
    workload: (a, b) => (a.course.workload_hours_per_week ?? NO_DATA) - (b.course.workload_hours_per_week ?? NO_DATA),
    passRate: (a, b) => (b.course.grade_summary.pass_rate ?? 0) - (a.course.grade_summary.pass_rate ?? 0),
};

function matchesSearch(course, query) {
    const searchable = [
        course.course_name,
        course.module_code,
        course.course_id,
        course.module_description,
        ...(course.topics || []),
        course.offering.lecturer,
    ].join(' ').toLowerCase();
    return searchable.includes(query);
}

function matchesFilters(course, filters) {
    if (filters.type !== 'all' && course.course_type !== filters.type) return false;
    if (filters.language !== 'all' && course.language !== filters.language) return false;
    if (filters.group !== 'all' && !course.degree_groups.includes(filters.group)) return false;
    // Courses without workload or ECTS data drop out once these filters are used.
    const hours = course.workload_hours_per_week;
    if (filters.maxHours !== 'all' && !(hours != null && hours <= Number(filters.maxHours))) return false;
    if (filters.ects !== 'all' && !(course.ects != null && ECTS_RANGES[filters.ects](course.ects))) return false;
    return true;
}

const distinctSorted = (values) => [...new Set(values)].sort();

export default function CatalogPage() {
    const {profile} = useAppState();
    const {data: courses, error, loading, reload} = useAsync(() => api.listCourses(), []);
    const [query, setQuery] = useState('');
    const [filters, setFilters] = useState(DEFAULT_FILTERS);
    const [showFiltersOnMobile, setShowFiltersOnMobile] = useState(false);
    const [shownCount, setShownCount] = useState(PAGE_SIZE);
    const hasProfile = hasRecommendationInputs(profile);

    // Match scores come from the recommender; the catalog itself works without a profile.
    const {data: recommendations} = useAsync(
        () => (hasProfile ? api.getRecommendations(profile) : Promise.resolve(null)),
        [hasProfile, profileKey(profile)],
    );

    const results = useMemo(() => {
        const matchById = Object.fromEntries((recommendations?.results || []).map((r) => [r.course.course_id, r.match]));
        const search = query.trim().toLowerCase();
        return (courses || [])
            .filter((course) => matchesSearch(course, search) && matchesFilters(course, filters))
            .map((course) => ({course, match: matchById[course.course_id] ?? null}))
            .sort(SORTERS[filters.sort]);
    }, [courses, recommendations, query, filters]);

    if (loading) return <Loading/>;
    if (error) return <ErrorBox error={error} onRetry={reload}/>;

    const activeFilterCount = Object.entries(filters).filter(([key, value]) => key !== 'sort' && value !== 'all').length;
    const setFilter = (key) => (e) => {
        setFilters({...filters, [key]: e.target.value});
        setShownCount(PAGE_SIZE);
    };
    const clearFilters = () => {
        setFilters(DEFAULT_FILTERS);
        setQuery('');
    };

    return (
        <div>
            <div className="eyebrow">
                {DEGREE.degree_name} · {CURRENT_SEMESTER.short}
            </div>
            <h1 className="page-title mt-2">Course catalog</h1>
            <p className="lead mt-2">
                Every module offered in your program this semester, with past statistics and student ratings.
            </p>

            <div className="mt-6 flex gap-2">
                <div className="relative flex-1">
                    <Search className="size-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"/>
                    <input
                        type="search"
                        value={query}
                        onChange={(e) => {
                            setQuery(e.target.value);
                            setShownCount(PAGE_SIZE);
                        }}
                        placeholder="Search by name, module ID, topic or lecturer"
                        className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm focus-ring"
                    />
                </div>
                <button
                    type="button"
                    onClick={() => setShowFiltersOnMobile((shown) => !shown)}
                    className="btn btn-secondary lg:hidden"
                    aria-expanded={showFiltersOnMobile}
                >
                    <SlidersHorizontal className="size-4"/>
                    Filters{activeFilterCount ? ` (${activeFilterCount})` : ''}
                </button>
            </div>

            <div
                className={`${showFiltersOnMobile ? 'grid' : 'hidden'} lg:grid grid-cols-2 lg:grid-cols-6 gap-3 mt-3 p-4 lg:p-0 rounded-xl bg-white lg:bg-transparent border border-slate-200 lg:border-0`}>
                <FilterSelect label="Type" value={filters.type} onChange={setFilter('type')}>
                    <option value="all">All types</option>
                    {distinctSorted(courses.map((c) => c.course_type)).map((type) => <option
                        key={type}>{type}</option>)}
                </FilterSelect>
                <FilterSelect label="Language" value={filters.language} onChange={setFilter('language')}>
                    <option value="all">Any language</option>
                    {distinctSorted(courses.map((c) => c.language)).map((language) => <option
                        key={language}>{language}</option>)}
                </FilterSelect>
                <FilterSelect label="Module area" value={filters.group} onChange={setFilter('group')}>
                    <option value="all">All areas</option>
                    {distinctSorted(courses.flatMap((c) => c.degree_groups)).map((group) => <option
                        key={group}>{group}</option>)}
                </FilterSelect>
                <FilterSelect label="ECTS" value={filters.ects} onChange={setFilter('ects')}>
                    <option value="all">Any</option>
                    <option value="small">Up to 5</option>
                    <option value="medium">6 to 8</option>
                    <option value="large">9 or more</option>
                </FilterSelect>
                <FilterSelect label="Workload" value={filters.maxHours} onChange={setFilter('maxHours')}>
                    <option value="all">Any</option>
                    <option value="6">Up to 6 h / week</option>
                    <option value="10">Up to 10 h / week</option>
                    <option value="13">Up to 13 h / week</option>
                </FilterSelect>
                <FilterSelect label="Sort by" value={filters.sort} onChange={setFilter('sort')}>
                    <option value="name">Name</option>
                    {hasProfile && <option value="match">Best match</option>}
                    <option value="rating">Best rated</option>
                    <option value="passRate">Highest pass rate</option>
                    <option value="workload">Lowest workload</option>
                </FilterSelect>
            </div>

            <div className="flex items-center justify-between mt-5 text-xs text-slate-500">
                <span>
                    {results.length} of {courses.length} courses
                </span>
                {(activeFilterCount > 0 || query) && (
                    <button
                        type="button"
                        onClick={clearFilters}
                        className="inline-flex items-center gap-1 link"
                    >
                        <X className="size-3.5"/> Clear filters
                    </button>
                )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-3">
                {results.length === 0 && (
                    <p className="md:col-span-2 text-sm text-slate-500 py-12 text-center">No courses match your
                        search.</p>
                )}
                {results.slice(0, shownCount).map(({course, match}) => (
                    <CourseCard key={course.course_id} course={course} match={match}/>
                ))}
            </div>
            {results.length > shownCount && (
                <div className="text-center mt-6">
                    <button
                        type="button"
                        onClick={() => setShownCount((n) => n + PAGE_SIZE)}
                        className="btn btn-secondary"
                    >
                        Show more ({results.length - shownCount} left)
                    </button>
                </div>
            )}
        </div>
    );
}

function FilterSelect({label, value, onChange, children}) {
    return (
        <Field label={label}>
            <select value={value} onChange={onChange} className="input">
                {children}
            </select>
        </Field>
    );
}

function CourseCard({course, match}) {
    const {grade_summary: grades, rating} = course;
    const stats = [
        ['Pass rate', formatPercent(grades.pass_rate)],
        ['Avg grade', formatGrade(grades.average_grade)],
        ['Workload', hoursLabel(course.workload_hours_per_week, ' h')],
        ['Rating', rating.average == null ? '—' : `${rating.average.toFixed(1)} (${rating.count})`],
    ];
    return (
        <article className="card flex flex-col hover:border-slate-300 transition">
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <div
                        className="text-2xs font-mono font-semibold text-blue-700">{course.module_code || course.course_id}</div>
                    <Link
                        to={`/courses/${course.course_id}`}
                        className="block card-title mt-0.5 hover:text-blue-700 transition"
                    >
                        {course.course_name}
                    </Link>
                </div>
                {match != null && (
                    <span
                        className={`shrink-0 text-xs font-bold px-2 py-1 rounded-lg ${match >= 80 ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                        {match}%
                    </span>
                )}
            </div>
            <div className="flex flex-wrap gap-1.5 mt-2.5">
                <CourseTags course={course}/>
            </div>
            <p className="text-xs text-slate-600 mt-3 leading-relaxed line-clamp-2">
                {course.module_description || 'No description in TUMonline yet.'}
            </p>
            <dl className="grid grid-cols-4 gap-2 mt-4 mb-4 text-center">
                {stats.map(([label, value]) => (
                    <div key={label} className="bg-slate-50 rounded-lg py-2 px-1 min-w-0">
                        <dt className="text-3xs text-slate-500">{label}</dt>
                        <dd className="text-xs font-bold text-slate-900 truncate">{value}</dd>
                    </div>
                ))}
            </dl>
            <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 mt-auto">
                <span className="text-2xs text-slate-500 truncate">{formatSchedule(course.offering.schedule)}</span>
                <PlanToggleButton courseId={course.course_id} addLabel="Plan" className="shrink-0"/>
            </div>
        </article>
    );
}
