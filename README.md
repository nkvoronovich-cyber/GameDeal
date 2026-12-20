git clone https://github.com/nkvoronovich-cyber/GameDeal.git
cd GameDeal
git mv README.md README.old.md
npx create-next-app@latest . --typescript --tailwind --eslint --app --src-dir=false --import-alias "@/*"
