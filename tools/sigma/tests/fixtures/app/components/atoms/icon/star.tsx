import type { SVGProps } from "react";

const SvgStar = ({ color = "#FFC5ED", ...props }: SVGProps<SVGSVGElement>) => (
  <svg fill={color} {...props} />
);

export default SvgStar;
