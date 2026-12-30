import { useEffect } from "react";
import { Link } from "wouter";
import { clearPageStructuredData } from "@/utils/server-structured-data";
import { removedPageCopy } from "@workspace/seo-shared/retired-pages";
import { SeoHead } from "@/components/seo/SeoHead";

export default function RemovedPage({ path }: { path: string }) {
  const { lang, dir, title, description, home, back } = removedPageCopy(path);
  useEffect(() => { clearPageStructuredData(); }, [path]);
  return (
    <section lang={lang} dir={dir} aria-labelledby="removed-title"
      className="grid min-h-[440px] place-items-center px-6 py-16 text-center text-white md:min-h-[60svh] md:py-24">
      <SeoHead clearCanonical seoData={{
        title: `410 – ${title} | MegaRadio`, description, robots: "noindex, follow", hreflangs: [],
      }} />
      <div className="w-full max-w-md">
        <p aria-hidden="true" className="text-[clamp(4.5rem,15vw,8rem)] font-bold leading-none text-[#FF4199]">410</p>
        <h1 id="removed-title" className="mt-4 text-2xl font-bold md:mt-6 md:text-4xl">{title}</h1>
        <p className="mx-auto mt-3 max-w-sm text-base leading-relaxed text-[#b8b8b8]">{description}</p>
        <Link href={home} className="mt-7 inline-flex min-h-11 items-center justify-center rounded-full bg-[#FF4199] px-6 py-2.5 text-sm font-bold text-[#101010] hover:bg-[#ff70b4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#FF4199]">
          {back}
        </Link>
      </div>
    </section>
  );
}
