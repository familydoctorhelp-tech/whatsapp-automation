-- Switch payment provider default from razorpay to phonepe.
alter table public.payments alter column provider set default 'phonepe';
update public.payments set provider = 'phonepe' where provider = 'razorpay';
