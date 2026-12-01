export interface ComboItemInput {
  productId: string;
  quantity: number;
  availableSizes?: string[];
}

export interface EnrichedProductData {
  id: string;
  name: string;
  category: string;
  image: string;
  startingPrice: number;
  colors?: string[];
  sizes?: string[];
}

export interface EnrichedComboItem extends ComboItemInput {
  product?: EnrichedProductData;
}

export interface SizePriceOverride {
  comboPrice: number;
  originalPrice?: number;
  savings?: number;
}

export interface Combo {
  id: string;
  name: string;
  subtitle?: string;
  description?: string;
  isPopular: boolean;
  isActive: boolean;
  items: EnrichedComboItem[];
  originalPrice: number;
  comboPrice: number;
  savings: number;
  sizePricing?: Record<string, SizePriceOverride>;
  displayOrder?: number;
  createdAt?: string;
  updatedAt?: string;
}

export const DEFAULT_COMBOS = [
  {
    id: 'combo-1',
    name: '2 Polo T-Shirts',
    subtitle: 'Classic Duo',
    description: 'Two refined pique polo shirts tailored with custom logo embroidery or high-density chest print.',
    isPopular: false,
    isActive: true,
    displayOrder: 1,
    originalPrice: 899,
    comboPrice: 899,
    savings: 0,
    items: [
      {
        productId: 'polo-corporate',
        quantity: 2,
        availableSizes: ['S', 'M', 'L', 'XL', 'XXL']
      }
    ],
    sizePricing: {},
  },
  {
    id: 'combo-2',
    name: '5 T-Shirts',
    subtitle: 'Best Value',
    description: 'Five premium bio-washed round neck tees with custom front and back printing for your squad.',
    isPopular: true,
    isActive: true,
    displayOrder: 2,
    originalPrice: 1999,
    comboPrice: 1099,
    savings: 900,
    items: [
      {
        productId: 'tshirt-roundneck',
        quantity: 5,
        availableSizes: ['S', 'M', 'L', 'XL', 'XXL']
      }
    ],
    sizePricing: {},
  },
  {
    id: 'combo-3',
    name: '10 Polo T-Shirts',
    subtitle: 'Executive Squad',
    description: 'Ten executive polo shirts crafted for company offsites, department merch, and leadership teams.',
    isPopular: false,
    isActive: true,
    displayOrder: 3,
    originalPrice: 3499,
    comboPrice: 2499,
    savings: 1000,
    items: [
      {
        productId: 'polo-corporate',
        quantity: 10,
        availableSizes: ['S', 'M', 'L', 'XL', 'XXL']
      }
    ],
    sizePricing: {},
  }
];

