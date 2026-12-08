import {Link} from '../lib/router';
import {ectsLabel, formatGrade, formatPercent, workloadLabel} from '../lib/format';
import {useAppState} from '../state/AppState';

export function Field({label, children, className = ''}) {
    return (
        <label className={`field ${className}`}>
            <span className="field__label">{label}</span>
            {children}
        </label>
    );
}

// A page section with its title in the left column.
export function Section({title, children, id}) {
    return (
        <section className="section" id={id}>
            <h2 className="section__title">{title}</h2>
            <div className="section__body">{children}</div>
        </section>
    );
}

export function PageHead({kicker, title, ink = false}) {
    return (
        <header className="page-head">
            {kicker && <div className="page-head__kicker">{kicker}</div>}
            <h1 className={`page-title${ink ? ' page-title--ink' : ''}`}>{title}</h1>
        </header>
    );
}

export function Tag({children, tone, size}) {
    const classes = ['tag', tone && `tag--${tone}`, size && `tag--${size}`].filter(Boolean).join(' ');
    return <span className={classes}>{children}</span>;
}

export function WorkloadTag({workload}) {
    if (!workload) return null;
    return <Tag tone={workload}>{workloadLabel(workload)} workload</Tag>;
}

export function CourseTags({course}) {
    return (
        <>
            {course.course_type && <Tag tone="type">{course.course_type}</Tag>}
            {course.ects != null && <Tag>{ectsLabel(course.ects)}</Tag>}
            <WorkloadTag workload={course.workload}/>
        </>
    );
}

export function PlanToggleButton({courseId, className = 'btn btn--secondary'}) {
    const {plan, togglePlan} = useAppState();
    const planned = plan.includes(courseId);
    return (
        <button
            type="button"
            onClick={() => togglePlan(courseId)}
            className={className}
            title={planned ? 'Remove from your plan' : undefined}
        >
            {planned ? '✓ In your plan' : 'Add to plan'}
        </button>
    );
}

// `inputProps` and `dropZoneProps` come from useFileDrop
export function DropZone({label, hint, dragging, inputProps, dropZoneProps, accept, multiple}) {
    return (
        <div {...dropZoneProps} data-active={dragging || undefined} className="drop-zone">
            <div className="drop-zone__title">{label}</div>
            <div className="drop-zone__hint">{hint}</div>
            <div className="drop-zone__picker">
                <span className="field__label">Choose a file</span>
                {/* The whole zone opens the picker; stop the input's own click from opening it twice. */}
                <input {...inputProps} className="" accept={accept} multiple={multiple}
                       onClick={(e) => e.stopPropagation()}/>
            </div>
        </div>
    );
}

export function MatchScore({match}) {
    return (
        <div className="match">
            <div className="match__value">{match}%</div>
            <div className="match__label">match for you</div>
        </div>
    );
}

// Pass rate, average grade, workload and rating on a tinted strip.
export function CourseStats({course, large = false}) {
    const grades = course.grade_summary;
    const {rating} = course;
    return (
        <dl className={`stats${large ? ' stats--lg' : ''}`}>
            <Stat label="Pass rate" value={formatPercent(grades.pass_rate)}/>
            <Stat label="Average grade" value={formatGrade(grades.average_grade)}/>
            <Stat label="Workload" value={workloadLabel(course.workload)}/>
            <Stat
                label="Student rating"
                value={rating.average == null ? '—' : <Rating value={rating.average}/>}
                sub={`${rating.count} ${rating.count === 1 ? 'review' : 'reviews'}`}
            />
        </dl>
    );
}

// `text` suits longer values such as a course type or lecture times.
export function Stat({label, value, sub, text = false}) {
    return (
        <div>
            <dt className="stat__label">{label}</dt>
            <dd className={`stat__value${text ? ' stat__value--text' : ''}`}>{value}</dd>
            {sub && <dd className="stat__sub">{sub}</dd>}
        </div>
    );
}

export function BackLink({to, children}) {
    return <Link to={to} className="back-link">← {children}</Link>;
}

export function Loading({label = 'Loading…'}) {
    return (
        <div className="loading">
            <span className="spinner" aria-hidden/>
            {label}
        </div>
    );
}

export function ErrorBox({error, onRetry}) {
    return (
        <div className="alert" role="alert">
            <span>Something went wrong: {error?.message || String(error)}</span>
            {onRetry && <button type="button" onClick={onRetry} className="link link--strong">Try again</button>}
        </div>
    );
}

export function StarIcon({filled}) {
    return (
        <svg viewBox="0 0 20 20" className="star" data-filled={filled || undefined} aria-hidden>
            <path d="M10 1.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L10 14.9l-5.2 2.7 1-5.8L1.5 7.7l5.9-.9z"/>
        </svg>
    );
}

export function Stars({value}) {
    return (
        <span className="stars" role="img" aria-label={`${value} out of 5`}>
            {[1, 2, 3, 4, 5].map((i) => <StarIcon key={i} filled={i <= Math.round(value)}/>)}
        </span>
    );
}

// Stars followed by the number, e.g. ★★★★☆ 4.1
export function Rating({value}) {
    return (
        <span className="rating">
            <Stars value={value}/>
            <span className="rating__value">{value.toFixed(1)}</span>
        </span>
    );
}
