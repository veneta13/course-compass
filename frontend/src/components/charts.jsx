// grade distribution bar chart

import {Bar, BarChart, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis} from 'recharts';
import {GRADE_BANDS} from '../lib/format';

function GradeTooltip({active, payload}) {
    if (!active || !payload?.length) return null;
    const band = payload[0].payload;
    return (
        <div className="px-2 py-1 rounded-md bg-slate-900 text-white text-2xs whitespace-nowrap shadow">
            {band.label}: {band.count} students ({band.percent}%)
        </div>
    );
}

export function GradeDistributionChart({summary}) {
    const {bands, total_students: total} = summary;
    if (!total) return <p className="text-xs text-slate-500 py-10 text-center">No grade data yet.</p>;

    const data = GRADE_BANDS.map((band) => ({
        ...band,
        count: bands[band.key],
        percent: Math.round((bands[band.key] / total) * 100),
    }));

    return (
        <div>
            <div className="grade-chart h-44" role="img" aria-label="Grade distribution bar chart">
                <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data} margin={{top: 18, right: 0, bottom: 0, left: 0}} barCategoryGap={3}>
                        <XAxis dataKey="label" tickLine={false} interval={0} tick={{fill: 'currentColor'}}/>
                        <Tooltip content={<GradeTooltip/>} cursor={false} isAnimationActive={false}/>
                        <Bar dataKey="count" radius={[4, 4, 0, 0]} minPointSize={2} isAnimationActive={false}>
                            <LabelList dataKey="percent" position="top" formatter={(percent) => `${percent}%`}/>
                            {data.map((band) => (
                                <Cell key={band.key} className={band.key === 'failed' ? 'failed-bar' : undefined}/>
                            ))}
                        </Bar>
                    </BarChart>
                </ResponsiveContainer>
            </div>
            <table className="sr-only">
                <caption>Grade distribution</caption>
                <tbody>
                {data.map((band) => (
                    <tr key={band.key}>
                        <th>{band.label}</th>
                        <td>{band.count}</td>
                    </tr>
                ))}
                </tbody>
            </table>
        </div>
    );
}
