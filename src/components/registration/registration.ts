import type { UseFormReturn } from 'react-hook-form';

export const EMPTY = {
  full_name: '', email: '', mobile: '', date_of_birth: '', gender: '',
  address: '', city: '', state: '', pincode: '',
  class: '', board: '', school_name: '', academic_year: '', percentage: '',
  photo_url: '', signature_url: '',
};

export type Registration = typeof EMPTY;
export type RegistrationForm = UseFormReturn<Registration>;

export const STATES = [
  'Andhra Pradesh', 'Telangana', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Delhi', 'Goa', 'Gujarat', 'Haryana',
  'Himachal Pradesh', 'Jammu & Kashmir', 'Jharkhand', 'Karnataka', 'Kerala', 'Ladakh', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Tripura', 'Uttar Pradesh',
  'Uttarakhand', 'West Bengal',
];
export const BOARDS = ['State Board', 'CBSE', 'ICSE', 'IB', 'Cambridge', 'Other'];
export const CLASSES = ['6th', '7th', '8th', '9th', '10th', '11th', '12th', 'Graduate', 'Post Graduate'];
