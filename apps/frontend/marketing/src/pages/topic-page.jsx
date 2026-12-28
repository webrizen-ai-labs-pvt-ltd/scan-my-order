import { Link, useLocation } from 'react-router-dom';
import kitchen from '../assets/screens/kitchen.webp';
import menu from '../assets/screens/menu.webp';
import pos from '../assets/screens/pos.webp';
import { Action } from '../components/action';
import { Block, Facts, Points, Steps } from '../components/app-page';
import { Questions } from '../components/questions';
import { Phone, Screen } from '../components/screen';
import { topicAt, topics } from '../data/topics';
import { usePageMeta } from '../lib/use-page-meta';
import { Cta } from '../sections/cta';

const PICTURES = {
  pos: <Screen src={pos} focus="right" eager alt="Counter billing with a nine-item bill, tax and payment method" />,
  kitchen: <Screen src={kitchen} eager alt="Kitchen screen with six orders, their tables and minutes waiting" />,
  menu: <Phone src={menu} eager alt="Menu on a guest’s phone with starters, prices, ratings and a cart total" className="mx-auto w-60 lg:w-[17rem]" />,
};

/** A page about one thing the product does. Its words are in data/topics.js. */
export default function TopicPage() {
  usePageMeta();
  const { pathname } = useLocation();
  const topic = topicAt(pathname.replace(/(.)\/+$/, '$1'));
  const others = topics.filter((t) => t !== topic);
  const picture = PICTURES[topic.picture];

  return (
    <>
      <article className="mx-auto max-w-[1184px] px-4 pb-14 pt-12 md:px-8 md:pt-20">
        <header className={picture ? 'grid items-center gap-12 lg:grid-cols-[1fr_1.1fr] lg:gap-16' : 'max-w-3xl'}>
          <div>
            <h1 className="text-balance font-elsie text-[2.5rem] leading-[1.06] md:text-6xl">{topic.heading}</h1>
            <p className="mt-6 max-w-[58ch] text-pretty text-lg leading-relaxed">{topic.answer}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Action to="/contact">Start free trial</Action>
              <Action to="/pricing" look="quiet">See pricing</Action>
            </div>
          </div>
          {picture && <div>{picture}</div>}
        </header>
        <div className="mt-14 md:mt-20">
          <Points points={topic.points} />
          <Steps title={topic.stepsTitle} steps={topic.steps} />
          <Facts facts={topic.facts} />
          <Block title="Questions"><Questions items={topic.questions} /></Block>
          <Block title="Works together with">
            <ul className="grid gap-x-10 gap-y-2 sm:grid-cols-2">
              {others.map((t) => (
                <li key={t.path}><Link to={t.path} className="block rounded-md py-2.5"><span className="font-semibold underline underline-offset-4">{t.name}</span><span className="mt-0.5 block text-muted-foreground">{t.hint}</span></Link></li>
              ))}
            </ul>
          </Block>
        </div>
      </article>
      <Cta />
    </>
  );
}
