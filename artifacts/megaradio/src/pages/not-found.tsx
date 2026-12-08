import { Link } from "wouter";
import { SeoHead } from "@/components/seo/SeoHead";
import { useSeoRouting } from "@/hooks/useSeoRouting";
import { useTranslation } from "@/hooks/useTranslation";

export default function NotFound() {
  const { t } = useTranslation();
  const { getLocalizedUrl } = useSeoRouting();
  const title = t("404_page_not_found", "Page not found");
  const description = t("404_description", "The page you are looking for does not exist.");

  return (
    <>
      <SeoHead
        clearCanonical
        seoData={{ title: `404 – ${title} | MegaRadio`, description, robots: "noindex, follow" }}
      />
      <section
        aria-labelledby="not-found-title"
        className="grid min-h-[440px] place-items-center px-6 py-16 text-center text-white md:min-h-[60svh] md:py-24"
      >
        <div className="w-full max-w-md">
          <p aria-hidden="true" className="text-[clamp(4.5rem,15vw,8rem)] font-bold leading-none text-[#FF4199]">
            404
          </p>
          <h1 id="not-found-title" className="mt-4 text-2xl font-bold md:mt-6 md:text-4xl">{title}</h1>
          <p className="mx-auto mt-3 max-w-sm text-base leading-relaxed text-[#b8b8b8]">{description}</p>
          <Link
            href={getLocalizedUrl("/")}
            className="mt-7 inline-flex min-h-11 items-center justify-center rounded-full bg-[#FF4199] px-6 py-2.5 text-sm font-bold text-[#101010] transition-colors hover:bg-[#ff70b4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#FF4199]"
          >
            {t("go_home", "Back to home")}
          </Link>
        </div>
      </section>
    </>
  );
}
