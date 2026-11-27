-- Starter specialisations (admin can rename / deactivate / add more in the Admin Panel).
insert into public.specialisations (name_en, name_kn, sort_order) values
  ('General Ayurveda',        'ಸಾಮಾನ್ಯ ಆಯುರ್ವೇದ',                 10),
  ('Skin & Hair',             'ಚರ್ಮ ಮತ್ತು ಕೂದಲು',                 20),
  ('Women''s Health',         'ಮಹಿಳಾ ಆರೋಗ್ಯ',                     30),
  ('Child Health',            'ಮಕ್ಕಳ ಆರೋಗ್ಯ',                      40),
  ('Joint & Bone Care',       'ಕೀಲು ಮತ್ತು ಮೂಳೆ ಆರೈಕೆ',              50),
  ('Digestive Health',        'ಜೀರ್ಣಕ್ರಿಯೆ ಆರೋಗ್ಯ',                 60),
  ('Panchakarma',             'ಪಂಚಕರ್ಮ',                          70),
  ('Diabetes & Lifestyle',    'ಮಧುಮೇಹ ಮತ್ತು ಜೀವನಶೈಲಿ',            80),
  ('ENT & Eye',               'ಕಿವಿ, ಮೂಗು, ಗಂಟಲು ಮತ್ತು ಕಣ್ಣು',         90),
  ('Mental Wellness & Sleep', 'ಮಾನಸಿಕ ಆರೋಗ್ಯ ಮತ್ತು ನಿದ್ರೆ',          100)
on conflict (name_en) do nothing;
