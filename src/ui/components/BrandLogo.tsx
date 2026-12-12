/** Decorative CSS brand mark: four fanned cards + UNO wordmark. */
export function BrandLogo() {
  return (
    <div className="brand">
      <div className="brand__fan" aria-hidden="true">
        <span className="brand__card brand__card--red" />
        <span className="brand__card brand__card--blue" />
        <span className="brand__card brand__card--green" />
        <span className="brand__card brand__card--yellow" />
      </div>
      <span className="brand__word">UNO</span>
      <span className="brand__tagline">みんなで、すぐに。</span>
    </div>
  );
}
