/** The procedures offered in the UI. Only those with a knowledge file are available. */
export const PROCEDURE_CATALOGUE = [
  {
    id: "5b0f7c2e-1d3a-4e8b-9a51-2f6c8d4b7a10",
    slug: "knee-replacement",
    name: "Knee Replacement",
    description: "Replacing damaged parts of the knee joint with artificial parts.",
    available: true,
  },
  {
    id: "8c41a9d7-6b2f-4c35-8e19-7a0d5f3b2c21",
    slug: "cataract-surgery",
    name: "Cataract Surgery",
    description: "Content coming soon.",
    available: false,
  },
  {
    id: "2e9d6b14-3a7c-4f80-b5d2-9c1e4a8f6d32",
    slug: "gallbladder-removal",
    name: "Gallbladder Removal",
    description: "An operation to take out the gallbladder.",
    available: true,
  },
  {
    id: "a7f35c88-0e41-4d9a-86c7-3b5d2f1e9a43",
    slug: "hernia-repair",
    name: "Hernia Repair",
    description: "Content coming soon.",
    available: false,
  },
  {
    id: "d1b84f26-9c05-4a7e-a3f8-6e2c7b9d0f54",
    slug: "angioplasty",
    name: "Angioplasty",
    description: "Content coming soon.",
    available: false,
  },
] as const;

export function procedureName(slug: string): string {
  return PROCEDURE_CATALOGUE.find((p) => p.slug === slug)?.name ?? slug;
}
