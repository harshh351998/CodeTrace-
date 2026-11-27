export interface CodeExample {
  id: string;
  title: string;
  source: string;
}

export const STARTER_PROGRAM = `numbers = [10, 25, 7, 42]

largest = numbers[0]

for number in numbers:
    if number > largest:
        largest = number

print(largest)
`;

export const PYTHON_EXAMPLES: CodeExample[] = [
  {
    id: 'variables',
    title: 'Variables',
    source: `a = 10
b = 20
c = a + b
print(c)
`,
  },
  {
    id: 'conditions',
    title: 'Conditions',
    source: `score = 78

if score >= 90:
    grade = "A"
elif score >= 75:
    grade = "B"
else:
    grade = "C"

print(grade)
`,
  },
  {
    id: 'loops',
    title: 'Loops',
    source: `total = 0

for n in [2, 4, 6, 8]:
    total = total + n

print(total)
`,
  },
  {
    id: 'functions',
    title: 'Functions',
    source: `def add(a, b):
    return a + b

result = add(10, 20)
print(result)
`,
  },
  {
    id: 'lists',
    title: 'Lists',
    source: `items = [1, 2]

items.append(3)
items[0] = 10
print(items)
`,
  },
  {
    id: 'dictionaries',
    title: 'Dictionaries',
    source: `user = {"name": "Ada", "score": 10}
user["score"] = 15
user["role"] = "admin"
print(user)
`,
  },
  {
    id: 'references',
    title: 'References',
    source: `a = [1, 2, 3]
b = a
b.append(4)

print("a =", a)
print("b =", b)
`,
  },
  {
    id: 'find-maximum',
    title: 'Find Maximum',
    source: `numbers = [10, 25, 7, 42, 18]

largest = numbers[0]

for number in numbers:
    if number > largest:
        largest = number

print(largest)
`,
  },
  {
    id: 'two-sum',
    title: 'Two Sum',
    source: `nums = [2, 7, 11, 15]
target = 9
seen = {}

for i, num in enumerate(nums):
    need = target - num
    if need in seen:
        print([seen[need], i])
        break
    seen[num] = i
`,
  },
  {
    id: 'binary-search',
    title: 'Binary Search',
    source: `nums = [3, 8, 14, 21, 29, 35, 42]
target = 29
low = 0
high = len(nums) - 1
found = -1

while low <= high:
    mid = (low + high) // 2
    if nums[mid] == target:
        found = mid
        break
    elif nums[mid] < target:
        low = mid + 1
    else:
        high = mid - 1

print(found)
`,
  },
  {
    id: 'factorial',
    title: 'Factorial',
    source: `def factorial(n):
    if n == 0:
        return 1
    return n * factorial(n - 1)

print(factorial(4))
`,
  },
  {
    id: 'index-error',
    title: 'Index Error',
    source: `numbers = [1, 2, 3]
print(numbers[10])
`,
  },
];
