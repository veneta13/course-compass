// Grade distribution as horizontal bars.

import {Fragment} from 'react';
import {GRADE_BANDS, plural} from '../lib/format';

export function GradeDistributionChart({summary}) {
    const {bands, total_students: total, semester_count: semesters} = summary;
    if (!total) return <p className="hint">No grade data yet.</p>;

    return (
        <div className="bars">
            {GRADE_BANDS.map((band) => {
                const count = bands[band.key];
                const percent = Math.round((count / total) * 100);
                const failed = band.key === 'failed';
                return (
                    <Fragment key={band.key}>
                        <span>{failed ? band.name : `${band.name} (${band.label})`}</span>
                        <div className="bar">
                            {/* Width depends on the data, so it is set inline. */}
                            <div
                                className={`bar__fill${failed ? ' bar__fill--failed' : ''}`}
                                style={{width: `${percent}%`}}
                            />
                        </div>
                        <span className="bars__count">{count} · {percent}%</span>
                    </Fragment>
                );
            })}
            <p className="bars__note">
                {total} {plural(total, 'student')} over {semesters} {plural(semesters, 'semester')}
            </p>
        </div>
    );
}
