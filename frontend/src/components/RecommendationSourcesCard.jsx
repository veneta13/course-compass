import {BarChart3, BookOpen, Calendar} from 'lucide-react';


const SOURCES = [
    {
        Icon: BookOpen,
        title: 'Module descriptions',
        description: 'Content, prerequisites and exam format for every TUM module',
    },
    {
        Icon: Calendar,
        title: "This semester's offering",
        description: 'Only courses running in winter 2026/27',
    },
    {
        Icon: BarChart3,
        title: 'Past course statistics & student opinions',
        description: 'Grade distributions and feedback from previous semesters',
    },
];

export default function RecommendationSourcesCard() {
    return (
        <section className="card">
            <h3 className="card-title mb-4">What the recommendations draw on</h3>
            <div className="space-y-4">
                {SOURCES.map(({Icon, title, description}) => (
                    <div key={title} className="flex items-start gap-3.5">
                        <div
                            className="size-8 rounded-lg bg-blue-50/80 border border-blue-100 flex items-center justify-center text-blue-600 shrink-0 mt-0.5">
                            <Icon className="size-4 stroke-[2.2]"/>
                        </div>
                        <div>
                            <p className="text-xs font-bold text-slate-900">{title}</p>
                            <p className="text-xs text-slate-500 mt-0.5 leading-normal">{description}</p>
                        </div>
                    </div>
                ))}
            </div>
        </section>
    );
}
