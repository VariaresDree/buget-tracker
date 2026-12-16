import {
  Baby,
  Briefcase,
  Bus,
  Coffee,
  Coins,
  Gamepad2,
  Gift,
  GraduationCap,
  HandHeart,
  HeartPulse,
  House,
  PawPrint,
  PiggyBank,
  Plane,
  Plug,
  Shirt,
  ShoppingCart,
  Tag,
  Users,
  Utensils,
  type LucideIcon,
} from 'lucide-react';

/** Stored on a category by key, so renaming a key orphans saved choices. */
export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  food: Utensils,
  coffee: Coffee,
  shopping: ShoppingCart,
  transport: Bus,
  travel: Plane,
  home: House,
  bills: Plug,
  health: HeartPulse,
  clothing: Shirt,
  education: GraduationCap,
  family: Users,
  baby: Baby,
  pets: PawPrint,
  fun: Gamepad2,
  gift: Gift,
  giving: HandHeart,
  savings: PiggyBank,
  work: Briefcase,
  income: Coins,
};

interface WithIcon {
  icon: string | null;
}

/** The category's own icon, else its group's, else a plain tag. */
export function categoryIcon(category?: WithIcon, group?: WithIcon): LucideIcon {
  return (
    CATEGORY_ICONS[category?.icon ?? ''] ?? CATEGORY_ICONS[group?.icon ?? ''] ?? Tag
  );
}
